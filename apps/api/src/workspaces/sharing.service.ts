import {
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { SharingRequest, SharingReason } from "@mise/validation/sharing";
import { PrismaService } from "../database/prisma.module.js";
import type { AuthenticatedRequest as Actor } from "../auth/auth.module.js";
import type { Prisma } from "../generated/prisma/client.js";
import {
  resolveActive,
  requireScope,
  retryTransaction,
  type Active,
} from "./active.js";
import { generateCode, digestCode } from "./invite-code.js";
import { quota } from "./limits.js";

type Tx = Prisma.TransactionClient;
type Scope = Pick<SharingRequest<"leave">, "workspaceId" | "membershipId">;
function fail(reason: SharingReason, status = 409): never {
  throw new HttpException({ reason }, status);
}
function owner(active: Active) {
  if (active.role !== "OWNER") throw new ForbiddenException();
}
const done = { ok: true } as const;
async function clock(tx: Tx) {
  const [row] = await tx.$queryRaw<
    { now: Date }[]
  >`SELECT clock_timestamp()::timestamptz(3) AS now`;
  return row!.now;
}
async function scope(
  tx: Tx,
  actor: Actor,
  data: Scope,
  write: boolean,
  related?: string,
) {
  const active = await resolveActive(
    tx,
    actor.identity.id,
    write,
    actor,
    related,
  );
  requireScope(active, data.workspaceId, data.membershipId);
  return active;
}

@Injectable()
export class SharingService {
  constructor(private readonly db: PrismaService) {}

  members(actor: Actor, data: SharingRequest<"members">) {
    return retryTransaction(this.db, async (tx) => {
      const { id: workspaceId } = await scope(tx, actor, data, false);
      const { cursor } = data,
        limit = Number(data.limit ?? 25);
      if (
        cursor &&
        !(await tx.workspaceMember.count({
          where: { workspaceId, membershipId: cursor },
        }))
      )
        fail("invalid-cursor", 410);
      const rows = await tx.workspaceMember.findMany({
        where: {
          workspaceId,
          ...(cursor ? { membershipId: { gt: cursor } } : {}),
        },
        select: {
          membershipId: true,
          userId: true,
          role: true,
          user: { select: { name: true } },
        },
        orderBy: { membershipId: "asc" },
        take: limit + 1,
      });
      return {
        items: rows
          .slice(0, limit)
          .map(({ membershipId, userId, role, user }) => ({
            membershipId,
            role,
            name: user.name,
            isSelf: userId === actor.identity.id,
          })),
        nextCursor: rows.length > limit ? rows[limit - 1]!.membershipId : null,
      };
    });
  }

  invites(actor: Actor, data: SharingRequest<"invites">) {
    return retryTransaction(this.db, async (tx) => {
      const active = await scope(tx, actor, data, false);
      owner(active);
      const where = { workspaceId: active.id, createdBy: actor.identity.id };
      const { cursor } = data,
        limit = Number(data.limit ?? 25);
      if (
        cursor &&
        !(await tx.workspaceInvite.count({ where: { ...where, id: cursor } }))
      )
        fail("invalid-cursor", 410);
      const rows = await tx.workspaceInvite.findMany({
        where,
        select: {
          id: true,
          createdAt: true,
          expiresAt: true,
          usedAt: true,
          revokedAt: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        take: limit + 1,
      });
      const now = await clock(tx);
      return {
        items: rows
          .slice(0, limit)
          .map(({ id, createdAt, expiresAt, usedAt, revokedAt }) => ({
            id,
            state: usedAt
              ? "used"
              : revokedAt
                ? "revoked"
                : expiresAt <= now
                  ? "expired"
                  : "pending",
            createdAt: createdAt.toISOString(),
            expiresAt: expiresAt.toISOString(),
            usedAt: usedAt?.toISOString() ?? null,
            revokedAt: revokedAt?.toISOString() ?? null,
          })),
        nextCursor: rows.length > limit ? rows[limit - 1]!.id : null,
      };
    });
  }

  rename(actor: Actor, data: SharingRequest<"rename">) {
    return retryTransaction(this.db, async (tx) => {
      const active = await scope(tx, actor, data, true);
      owner(active);
      if (active.name === data.name) return done;
      if (active.name !== data.expectedName) fail("name-changed");
      await tx.workspace.update({
        where: { id: active.id },
        data: { name: data.name },
      });
      return done;
    });
  }

  issue(actor: Actor, data: SharingRequest<"issue">) {
    return retryTransaction(this.db, async (tx) => {
      const active = await scope(tx, actor, data, true);
      owner(active);
      const now = await clock(tx);
      if (
        (await tx.workspaceInvite.count({
          where: {
            workspaceId: active.id,
            createdAt: { gt: new Date(now.getTime() - 3600000) },
          },
        })) >= 10
      )
        quota();
      const expiresAt = new Date(now.getTime() + 86400000);
      const code = generateCode();
      const { count } = await tx.workspaceInvite.createMany({
        data: [
          {
            id: data.id,
            workspaceId: active.id,
            createdBy: actor.identity.id,
            createdAt: now,
            expiresAt,
            digest: digestCode(code),
          },
        ],
        skipDuplicates: true,
      });
      if (!count) fail("already-issued");
      return { id: data.id, code, expiresAt: expiresAt.toISOString() };
    });
  }

  revoke(actor: Actor, data: SharingRequest<"revoke">) {
    return retryTransaction(this.db, async (tx) => {
      const active = await scope(tx, actor, data, true);
      owner(active);
      const invite = await tx.workspaceInvite.findFirst({
        where: {
          workspaceId: active.id,
          id: data.inviteId,
          createdBy: actor.identity.id,
        },
      });
      if (!invite) throw new NotFoundException();
      if (invite.usedAt) fail("invalid-invite", 404);
      if (!invite.revokedAt)
        await tx.workspaceInvite.update({
          where: { id: invite.id },
          data: { revokedAt: await clock(tx) },
        });
      return done;
    });
  }

  // The first lookup is only a lock hint. Never authorize from this snapshot.
  redeem(actor: Actor, data: SharingRequest<"preview" | "accept">) {
    const digest = digestCode(data.code);
    const userId = actor.identity.id;
    return retryTransaction(this.db, async (tx) => {
      const hint = await tx.workspaceInvite.findUnique({
        where: { digest },
        select: { workspaceId: true },
      });
      const accept = "inviteId" in data;
      const active = await scope(tx, actor, data, accept, hint?.workspaceId);
      if (!hint) fail("invalid-invite", 404);
      const invite = await tx.workspaceInvite.findUnique({ where: { digest } });
      if (
        !invite ||
        invite.workspaceId !== hint.workspaceId ||
        invite.createdBy === userId ||
        invite.revokedAt ||
        (accept && data.inviteId !== invite.id)
      )
        fail("invalid-invite", 404);
      if (invite.usedAt) {
        if (
          accept &&
          active.role === "MEMBER" &&
          active.id === invite.workspaceId &&
          invite.usedBy === userId &&
          invite.acceptedMembershipId === active.membershipId
        )
          return done;
        fail("invalid-invite", 404);
      }
      owner(active);
      if (active.hasOtherMembers) fail("has-members");
      // The issuer's original is already locked. A valid host cannot have an external edge.
      const host = await tx.workspace.findFirst({
        where: {
          id: invite.workspaceId,
          personalOwnerId: invite.createdBy,
          members: { some: { role: "OWNER", userId: invite.createdBy } },
        },
        select: { name: true },
      });
      if (
        !host ||
        (await tx.workspaceMember.count({
          where: { userId: invite.createdBy, role: "MEMBER" },
        }))
      )
        fail("invalid-invite", 404);
      const now = await clock(tx);
      if (invite.expiresAt <= now) fail("invalid-invite", 404);
      const pending = {
        workspaceId: active.id,
        usedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      };
      if (!accept)
        return {
          inviteId: invite.id,
          name: host.name,
          expiresAt: invite.expiresAt.toISOString(),
          revokesPending: !!(await tx.workspaceInvite.count({
            where: pending,
          })),
        };
      if (host.name !== data.expectedName) fail("name-changed");
      await tx.workspaceInvite.updateMany({
        where: pending,
        data: { revokedAt: now },
      });
      // bind_membership assigns the fresh grant, captures minCursor and rotates OWNER once.
      const member = await tx.workspaceMember.create({
        data: { userId, workspaceId: invite.workspaceId, role: "MEMBER" },
      });
      // Recheck the clock after any row wait. A failed consumption rolls back the entire join.
      await tx.$queryRaw`SELECT id FROM workspace_invites WHERE id=${invite.id}::uuid FOR UPDATE`;
      const consumed =
        await tx.$executeRaw`WITH stamp AS MATERIALIZED (SELECT clock_timestamp()::timestamptz(3) AS t)
 UPDATE workspace_invites SET "usedAt"=t,"usedBy"=${userId}::uuid,"acceptedMembershipId"=${member.membershipId}::uuid
 FROM stamp WHERE id=${invite.id}::uuid AND digest=${digest} AND "workspaceId"=${invite.workspaceId}::uuid AND "createdBy"=${invite.createdBy}::uuid
 AND "usedAt" IS NULL AND "revokedAt" IS NULL AND "expiresAt">t`;
      if (consumed !== 1) fail("invalid-invite", 404);
      return done;
    });
  }

  withdraw(actor: Actor, data: SharingRequest<"leave" | "remove">) {
    return retryTransaction(this.db, async (tx) => {
      const remove = "targetMembershipId" in data;
      const membershipId = remove ? data.targetMembershipId : data.membershipId;
      const where = {
        workspaceId: data.workspaceId,
        membershipId,
        role: "MEMBER" as const,
      };
      const hint = await tx.workspaceMember.findFirst({
        where,
        select: {
          userId: true,
          user: { select: { personalWorkspace: { select: { id: true } } } },
        },
      });
      const original = hint?.user.personalWorkspace?.id;
      const active = await scope(tx, actor, data, true, original);
      if (remove) owner(active);
      else if (active.role !== "MEMBER") throw new ForbiddenException();
      if (!hint || !original || (!remove && hint.userId !== actor.identity.id))
        throw new NotFoundException();
      // Do not follow a former member to a new destination outside our lock set.
      if (
        remove &&
        !(await tx.workspaceMember.count({
          where: { ...where, userId: hint.userId },
        }))
      )
        throw new NotFoundException();
      const target = remove
        ? await resolveActive(tx, hint.userId, true)
        : active;
      requireScope(target, active.id, membershipId);
      if (target.role !== "MEMBER") throw new ForbiddenException();
      const { count } = await tx.workspaceMember.deleteMany({
        where: { ...where, userId: hint.userId },
      });
      if (count !== 1) throw new NotFoundException();
      return done;
    });
  }
}
