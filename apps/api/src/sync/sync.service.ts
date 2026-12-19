import { persistShopping } from "../shopping/persist.js";
import { persistPlan } from "../plans/persist.js";
import { persist } from "../recipes/persist.js";
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  GoneException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  canonical,
  recordSchema,
  entities,
  eventSchema,
  problem,
  type Registry,
  resultSchema,
  operationSchema,
  type WireOperation,
  type SyncResult,
  type SyncPage,
} from "@mise/validation";
import { PrismaService } from "../database/prisma.module.js";
import type { Prisma, SyncEvent } from "../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;
const encode = (id: string, n: bigint) =>
  Buffer.from(id + ":" + n).toString("base64url");
function snapshot(row: SyncEvent) {
  const data = eventSchema.parse(row.payload);
  return recordSchema.parse({
    entity: data.entity,
    aggregateId: row.aggregateId,
    version: row.version,
    payload: data.value,
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
  });
}

@Injectable()
export class SyncService {
  registry: Registry = entities;
  constructor(private readonly db: PrismaService) {}
  private async authorize(
    tx: Tx,
    workspaceId: string,
    userId: string,
    write = false,
  ) {
    const member = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    if (!member) throw new NotFoundException();
    if (write && member.role !== "OWNER") throw new ForbiddenException();
  }
  read(
    userId: string,
    workspaceId: string,
    page?: { cursor: string; limit: number },
  ) {
    return this.db.$transaction(
      async (tx): Promise<SyncPage> => {
        await this.authorize(tx, workspaceId, userId);
        const { syncCursor } = await tx.workspace.findUniqueOrThrow({
          where: { id: workspaceId },
          select: { syncCursor: true },
        });
        if (!page) {
          const rows = await tx.$queryRaw<
            SyncEvent[]
          >`SELECT DISTINCT ON ("aggregateId") * FROM sync_events WHERE "workspaceId"=${workspaceId}::uuid ORDER BY "aggregateId", version DESC`;
          return {
            records: rows.map(snapshot),
            nextCursor: encode(workspaceId, syncCursor),
            hasMore: false,
          };
        }
        const value =
          Buffer.from(page.cursor, "base64url").toString().split(":")[1] ?? "";
        if (!/^\d{1,19}$/.test(value)) throw new GoneException();
        const after = BigInt(value);
        if (encode(workspaceId, after) !== page.cursor || after > syncCursor)
          throw new GoneException();
        const rows = await tx.syncEvent.findMany({
          where: { workspaceId, cursor: { gt: after } },
          orderBy: { cursor: "asc" },
          take: page.limit,
        });
        const last = rows.at(-1)?.cursor ?? after;
        if (
          last - after !== BigInt(rows.length) ||
          (!rows.length && last < syncCursor)
        )
          throw new GoneException();
        return {
          records: rows.map(snapshot),
          nextCursor: encode(workspaceId, last),
          hasMore: last < syncCursor,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  push(actorId: string, workspaceId: string, operations: WireOperation[]) {
    return this.db.$transaction(
      (tx) => this.pushInTransaction(tx, actorId, workspaceId, operations),
      { timeout: 30000 },
    );
  }
  async pushInTransaction(
    tx: Tx,
    actorId: string,
    workspaceId: string,
    operations: WireOperation[],
  ) {
    await this.authorize(tx, workspaceId, actorId, true);
    // Keep the workspace lock through commit, including receipt checks and writes.
    await tx.$queryRaw`SELECT id FROM workspaces WHERE id=${workspaceId}::uuid FOR UPDATE`;
    const members = await tx.$queryRaw<
      { role: string }[]
    >`SELECT role::text FROM workspace_members WHERE "workspaceId"=${workspaceId}::uuid AND "userId"=${actorId}::uuid FOR SHARE`;
    if (members[0]?.role !== "OWNER") throw new ForbiddenException();
    const results: SyncResult[] = [];
    for (const operation of operations)
      results.push(await this.apply(tx, actorId, workspaceId, operation));
    return results;
  }
  private async apply(
    tx: Tx,
    actorId: string,
    workspaceId: string,
    op: WireOperation,
  ): Promise<SyncResult> {
    const { operationId, aggregateId, baseVersion, payload } = op;
    const fingerprint = createHash("sha256")
      .update(canonical(op))
      .digest("hex");
    const previous = await tx.syncReceipt.findUnique({
      where: { workspaceId_operationId: { workspaceId, operationId } },
    });
    if (previous)
      return previous.actorId === actorId &&
        previous.fingerprint === fingerprint
        ? resultSchema.parse(previous.result)
        : {
            operationId,
            status: "rejected",
            reason: "id-reused",
            record: null,
          };
    const adapter = this.registry.get(op.entity);
    const parsed = operationSchema.safeParse(op);
    const error = parsed.success
      ? problem(this.registry, parsed.data)
      : "invalid-data";
    if (error || !adapter?.canWrite("OWNER")) {
      const result: SyncResult = {
        operationId,
        status: "rejected",
        reason: error ?? "forbidden",
        record: null,
      };
      await tx.syncReceipt.create({
        data: { workspaceId, operationId, actorId, fingerprint, result },
      });
      return result;
    }
    const current = await tx.syncEvent.findFirst({
      where: { workspaceId, aggregateId },
      orderBy: { version: "desc" },
    });
    const result: SyncResult = {
      operationId,
      status: "conflict",
      record: current ? snapshot(current) : null,
    };
    if (result.record && result.record.entity !== op.entity) {
      result.record = null;
      result.status = "rejected";
      result.reason = "wrong-entity";
    } else if (baseVersion === (current?.version ?? 0)) {
      if (Boolean(current?.deletedAt) !== (op.type === "restore")) {
        result.reason = current?.deletedAt ? "restore-required" : "not-deleted";
      } else {
        const now = new Date();
        const reason = await (
          op.entity === "shopping"
            ? persistShopping
            : op.entity === "plan"
              ? persistPlan
              : persist
        )(tx, workspaceId, op, now);
        if (reason) {
          result.status = "rejected";
          result.reason = reason;
        } else {
          const { syncCursor } = await tx.workspace.update({
            where: { id: workspaceId },
            data: { syncCursor: { increment: 1 } },
            select: { syncCursor: true },
          });
          const row = await tx.syncEvent.create({
            data: {
              workspaceId,
              cursor: syncCursor,
              aggregateId,
              version: baseVersion + 1,
              payload: { entity: op.entity, value: payload },
              updatedAt: now,
              deletedAt: payload ? null : now,
            },
          });
          result.status = "applied";
          result.record = snapshot(row);
        }
      }
    }
    await tx.syncReceipt.create({
      data: { workspaceId, operationId, actorId, fingerprint, result },
    });
    return result;
  }
}
