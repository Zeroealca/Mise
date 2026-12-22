import type { PrismaService } from "../database/prisma.module.js";
import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import type { AuthenticatedRequest } from "../auth/auth.module.js";

type Tx = Prisma.TransactionClient;
type Session = Pick<AuthenticatedRequest, "sessionId" | "expiresAt">;
export type Scope = { session?: Session; membershipId: string };

export async function resolveActive(
  tx: Tx,
  userId: string,
  write: boolean | "preview" = false,
  session?: Session,
  relatedWorkspace?: string,
) {
  await tx.$executeRaw`SET LOCAL lock_timeout = '4s'`;
  // Lock the original and possible destination in the same order as bind_membership.
  const locked = await tx.$queryRaw<{ id: string }[]>`
 SELECT id FROM workspaces WHERE id=${relatedWorkspace ?? null}::uuid OR "personalOwnerId"=${userId}::uuid OR id IN
 (SELECT "workspaceId" FROM workspace_members WHERE "userId"=${userId}::uuid)
 ORDER BY id ${write === "preview" ? Prisma.empty : write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`;
  // A removal may already hold a row lock. Resolve again after it commits.
  if (write !== "preview")
    await tx.$queryRaw`SELECT "membershipId" FROM workspace_members
 WHERE "userId"=${userId}::uuid OR (role='OWNER' AND "workspaceId" IN
 (SELECT "workspaceId" FROM workspace_members WHERE "userId"=${userId}::uuid))
 ORDER BY "workspaceId","userId" FOR SHARE`;
  if (session) {
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM "Session" WHERE id=${session.sessionId}::uuid AND "userId"=${userId}::uuid AND "expiresAt">clock_timestamp() FOR SHARE`;
    if (rows.length !== 1 || Date.parse(session.expiresAt) <= Date.now())
      throw new UnauthorizedException();
  }
  const memberships = await tx.workspaceMember.findMany({
    where: { userId },
    include: {
      workspace: {
        include: {
          _count: { select: { members: true } },
          members: { where: { role: "OWNER" }, select: { userId: true } },
        },
      },
    },
  });
  const original = memberships.find((m) => m.role === "OWNER");
  const external = memberships.find((m) => m.role === "MEMBER");
  if (
    !original ||
    original.workspace.personalOwnerId !== userId ||
    memberships.length !== (external ? 2 : 1) ||
    (external && original.workspace._count.members !== 1)
  )
    throw new ForbiddenException();
  const active = external ?? original;
  const w = active.workspace;
  const owners = w.members;
  // A join committed while we waited on the original. The fresh destination
  // was not in the lock snapshot. Fail closed and require rediscovery.
  if (!locked.some((row) => row.id === w.id))
    throw new ConflictException({ reason: "stale-membership" });
  if (
    owners.length !== 1 ||
    owners[0]?.userId !== w.personalOwnerId ||
    active.minCursor > w.syncCursor
  )
    throw new ForbiddenException();
  if (
    external &&
    (!w.personalOwnerId ||
      w.personalOwnerId === userId ||
      (await tx.workspaceMember.count({
        where: { userId: w.personalOwnerId, role: "MEMBER" },
      })))
  )
    throw new ForbiddenException();
  return {
    id: w.id,
    name: w.name,
    role: active.role,
    membershipId: active.membershipId,
    hasOtherMembers: w._count.members > 1,
    minCursor: active.minCursor,
    syncCursor: w.syncCursor,
  };
}
export type Active = Awaited<ReturnType<typeof resolveActive>>;
export function requireScope(active: Active, id: string, membershipId: string) {
  if (!membershipId || active.id !== id || active.membershipId !== membershipId)
    throw new ConflictException({ reason: "stale-membership" });
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === "object" && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;
}
function retryable(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034") return true;
  if (error.code !== "P2010") return false;
  const cause = field(error.meta?.driverAdapterError, "cause");
  const state = error.meta?.code ?? field(cause, "originalCode");
  return state === "40001" || state === "40P01";
}

// Only retry a transaction PostgreSQL has definitively rolled back.
export async function retryTransaction<T>(
  db: PrismaService,
  run: (tx: Tx) => Promise<T>,
  options?: {
    timeout?: number;
    isolationLevel?: Prisma.TransactionIsolationLevel;
  },
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(run, options);
    } catch (error) {
      if (attempt >= 2 || !retryable(error)) throw error;
    }
  }
}
