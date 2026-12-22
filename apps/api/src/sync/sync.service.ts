import {
  retryTransaction,
  resolveActive,
  requireScope,
  type Scope,
  type Active,
} from "../workspaces/active.js";
import { persistShopping } from "../shopping/persist.js";
import { persistPlan } from "../plans/persist.js";
import { persist } from "../recipes/persist.js";
import { Injectable, GoneException } from "@nestjs/common";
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
function visible(active: Active, row: Pick<SyncEvent, "cursor" | "deletedAt">) {
  return (
    active.role === "OWNER" || !row.deletedAt || row.cursor > active.minCursor
  );
}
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
  read(
    userId: string,
    workspaceId: string,
    page: { cursor: string; limit: number } | undefined,
    scope: Scope,
  ) {
    return retryTransaction(
      this.db,
      async (tx): Promise<SyncPage> => {
        const active = await resolveActive(tx, userId, false, scope.session);
        requireScope(active, workspaceId, scope.membershipId);
        const { syncCursor, minCursor } = active;
        if (!page) {
          const rows = await tx.$queryRaw<
            SyncEvent[]
          >`SELECT DISTINCT ON ("aggregateId") * FROM sync_events WHERE "workspaceId"=${workspaceId}::uuid ORDER BY "aggregateId", version DESC`;
          return {
            records: rows.filter((row) => visible(active, row)).map(snapshot),
            nextCursor: encode(workspaceId, syncCursor),
            hasMore: false,
          };
        }
        const value =
          Buffer.from(page.cursor, "base64url").toString().split(":")[1] ?? "";
        if (!/^\d{1,19}$/.test(value)) throw new GoneException();
        const after = BigInt(value);
        if (
          encode(workspaceId, after) !== page.cursor ||
          after < minCursor ||
          after > syncCursor
        )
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
      { isolationLevel: "ReadCommitted" },
    );
  }
  push(
    actorId: string,
    workspaceId: string,
    operations: WireOperation[],
    scope: Scope,
  ) {
    return retryTransaction(
      this.db,
      (tx) =>
        this.pushInTransaction(tx, actorId, workspaceId, operations, scope),
      { timeout: 30000 },
    );
  }
  async pushInTransaction(
    tx: Tx,
    actorId: string,
    workspaceId: string,
    operations: WireOperation[],
    scope: Scope,
  ) {
    const active = await resolveActive(tx, actorId, true, scope.session);
    requireScope(active, workspaceId, scope.membershipId);
    const results: SyncResult[] = [];
    for (const operation of operations)
      results.push(
        await this.apply(tx, actorId, workspaceId, operation, active),
      );
    return results;
  }
  private async apply(
    tx: Tx,
    actorId: string,
    workspaceId: string,
    op: WireOperation,
    active: Active,
  ): Promise<SyncResult> {
    const { operationId, aggregateId, baseVersion, payload } = op;
    const fingerprint = createHash("sha256")
      .update(
        active.role === "OWNER"
          ? canonical(op)
          : active.membershipId + ":" + canonical(op),
      )
      .digest("hex");
    const previous = await tx.syncReceipt.findUnique({
      where: { workspaceId_operationId: { workspaceId, operationId } },
    });
    const denied: SyncResult = {
      operationId,
      status: "rejected",
      reason: "forbidden",
      record: null,
    };
    if (previous) {
      if (previous.actorId !== actorId || previous.fingerprint !== fingerprint)
        return { ...denied, reason: "id-reused" };
      const saved = resultSchema.parse(previous.result);
      // Pre-fix conflicts may contain a hidden deletion. Check that exact
      // revision, not the current head (it may since have been restored).
      if (active.role === "MEMBER" && saved.record?.deletedAt) {
        const event = await tx.syncEvent.findUnique({
          where: {
            workspaceId_aggregateId_version: {
              workspaceId,
              aggregateId,
              version: saved.record.version,
            },
          },
          select: { cursor: true, deletedAt: true },
        });
        if (!event || !visible(active, event)) return denied;
      }
      return saved;
    }
    const adapter = this.registry.get(op.entity);
    const parsed = operationSchema.safeParse(op);
    const error = parsed.success
      ? problem(this.registry, parsed.data)
      : "invalid-data";
    const current = await tx.syncEvent.findFirst({
      where: { workspaceId, aggregateId },
      orderBy: { version: "desc" },
    });
    if (current && !visible(active, current)) {
      await tx.syncReceipt.create({
        data: {
          workspaceId,
          operationId,
          actorId,
          fingerprint,
          result: denied,
        },
      });
      return denied;
    }
    if (error || !adapter?.canWrite(active.role)) {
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
