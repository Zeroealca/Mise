import { Dexie, liveQuery, type Table } from "dexie";
import {
  canonical,
  operationSchema,
  entities,
  problem,
  validatePayload,
  type Payload,
  type Registry,
  type Operation,
  type SyncRecord,
  type SyncResult,
  type SyncPage,
  type Access,
} from "@mise/validation";
export { liveQuery };
export type Entry = {
  seq?: number;
  op: Operation;
  state: "pending" | "waiting" | "conflict" | "rejected" | "incompatible";
  result?: SyncResult;
};
export type EditContext = Readonly<{
  scope: string;
  entity: string;
  aggregateId: string;
  baseVersion: number;
  deleted: boolean;
  remoteVersion: number;
  draftId: string | null;
}>;
type Draft = {
  draftId: string;
  entity: string;
  aggregateId: string;
  payload: Operation["payload"];
  version: number;
};
export const scope = (a: Access) => a.user.id + ":" + a.workspace.id;
export function valid(a: Access | undefined): a is Access {
  return !!a && Date.parse(a.expiresAt) > Date.now();
}
export class Grants extends Dexie {
  declare access: Table<Access, string>;
  constructor() {
    super("mise-access");
    this.version(1).stores({ access: "" });
    this.version(2)
      .stores({ access: "" })
      .upgrade((tx) => tx.table("access").delete("active"));
  }
}
export function storageMessage(e: unknown) {
  return e instanceof Error && /quota/i.test(e.name + e.message)
    ? "No queda espacio en el dispositivo. Libera espacio y reintenta."
    : "No se pudo acceder al almacenamiento local. Revisa los permisos del navegador.";
}
export class StaleEdit extends Error {}
export class StaleResolution extends Error {}
export type Revision = {
  draftId: string;
  localVersion: number;
  remoteVersion: number;
  operationId: string;
};
export class LocalStore extends Dexie {
  declare remote: Table<SyncRecord, string>;
  declare drafts: Table<Draft, string>;
  declare outbox: Table<Entry, number>;
  declare meta: Table<string, string>;
  declare recovery: Table<
    { aggregateId: string; payload: unknown; original: unknown },
    number
  >;
  constructor(
    readonly account: Access,
    readonly registry: Registry = entities,
  ) {
    super("mise:" + scope(account));
    this.version(1).stores({
      remote: "aggregateId",
      drafts: "aggregateId",
      outbox: "++seq,&op.operationId,op.aggregateId",
      meta: "",
    });
    this.version(2)
      .stores({ outbox: "++seq,&op.operationId,op.aggregateId,state" })
      .upgrade((tx) =>
        tx
          .table("outbox")
          .toCollection()
          .modify((row) => {
            row.state ??= "pending";
          }),
      );
    this.version(3)
      .stores({
        outbox: "++seq,&op.operationId,op.aggregateId,state,[state+seq]",
      })
      .upgrade(async (tx) => {
        const seen = new Set<string>();
        await tx
          .table<Entry>("outbox")
          .toCollection()
          .modify((row) => {
            const key = row.op.aggregateId;
            if (seen.has(key)) row.state = "waiting";
            else if (row.state === "pending" && row.op.format !== 1)
              row.state = "incompatible";
            seen.add(key);
          });
      });
    this.version(4)
      .stores({ recovery: "++,aggregateId" })
      .upgrade(async (tx) => {
        const queue = tx.table<Entry>("outbox");
        const chains = new Map<string, Entry[]>();
        await queue.each((row) => {
          const id = row.op.aggregateId;
          const chain = chains.get(id) ?? [];
          chain.push(row);
          chains.set(id, chain);
        });
        for (const [id, chain] of chains) {
          const draft = await tx.table<Draft>("drafts").get(id);
          const first = chain[0]!;
          if (
            !draft ||
            !draft.draftId ||
            !Number.isSafeInteger(draft.version) ||
            draft.version !== (chain.at(-1)?.op.baseVersion ?? -1) + 1 ||
            draft.draftId !== chain.at(-1)?.op.operationId ||
            chain.some(
              ({ op }) =>
                !operationSchema.safeParse(op).success ||
                op.entity !== draft.entity,
            )
          ) {
            await queue.update(first.seq!, { state: "incompatible" });
          }
        }
      });
  }
  read(id: string) {
    return this.transaction(
      "r",
      this.drafts,
      this.remote,
      async () => (await this.drafts.get(id)) ?? (await this.remote.get(id)),
    );
  }
  create(entity: string): EditContext {
    return {
      scope: scope(this.account),
      entity,
      aggregateId: crypto.randomUUID(),
      baseVersion: 0,
      remoteVersion: 0,
      draftId: null,
      deleted: false,
    };
  }
  async edit(
    id: string,
  ): Promise<{ context: EditContext; payload: Payload | null }> {
    return this.transaction("r", this.drafts, this.remote, async () => {
      const draft = await this.drafts.get(id),
        remote = await this.remote.get(id);
      const row = draft ?? remote;
      if (!row) throw new Error("Missing aggregate");
      if (draft && !draft.draftId) throw new Error("Incompatible draft");
      return {
        context: {
          scope: scope(this.account),
          entity: row.entity,
          aggregateId: id,
          baseVersion: row.version,
          deleted: row.payload === null,
          remoteVersion: remote?.version ?? 0,
          draftId: draft?.draftId ?? null,
        },
        payload: row.payload,
      };
    });
  }
  private async append(
    context: EditContext,
    type: Operation["type"],
    payload: Payload | null,
  ) {
    const { aggregateId, baseVersion, entity } = context;
    if (
      context.scope !== scope(this.account) ||
      context.deleted !== (type === "restore")
    )
      throw new Error("Invalid edit context");
    const op = operationSchema.parse({
      operationId: crypto.randomUUID(),
      format: 1,
      entity,
      aggregateId,
      baseVersion,
      type,
      payload,
    });
    const error = problem(this.registry, op);
    if (error) throw new Error(error);
    const dependency = await this.outbox
      .where("op.aggregateId")
      .equals(op.aggregateId)
      .first();
    if (dependency?.state === "incompatible")
      throw new Error("Incompatible chain");
    await this.drafts.put({
      draftId: op.operationId,
      entity,
      aggregateId: op.aggregateId,
      payload: op.payload,
      version: baseVersion + 1,
    });
    await this.outbox.add({ op, state: dependency ? "waiting" : "pending" });
    return op;
  }
  async write(
    context: EditContext,
    type: Operation["type"],
    payload: Payload | null,
  ) {
    const result = await this.transaction("rw", this.tables, async () => {
      if (context.scope !== scope(this.account))
        throw new Error("Invalid scope");
      const id = context.aggregateId;
      const draft = await this.drafts.get(id),
        remote = await this.remote.get(id);
      // A numeric version alone cannot prove which local intent was confirmed.
      const confirmed =
        context.draftId &&
        !draft &&
        remote?.version === context.baseVersion &&
        (await this.meta.get("ack:" + id)) === context.draftId;
      const sameDraft = draft
        ? draft.draftId === context.draftId &&
          draft.version === context.baseVersion
        : context.draftId === null;
      // A stale canonical version is still safe to submit with its original
      // baseVersion. The server returns a conflict and keeps both versions.
      if (
        !confirmed &&
        (!sameDraft ||
          (draft && (remote?.version ?? 0) !== context.remoteVersion))
      ) {
        await this.recovery.add({
          aggregateId: id,
          payload,
          original: { context, type },
        });
        return null;
      }
      return this.append(context, type, payload);
    });
    if (!result)
      throw new StaleEdit("La edición cambió. Se conservó una copia local.");
    return result;
  }
  // Resolution supersedes the chain only after explicit confirmation of both revisions.
  resolve(
    id: string,
    choice: "local" | "remote" | "restore",
    seen: Revision,
    corrected?: Payload,
  ) {
    return this.transaction("rw", this.tables, async () => {
      const entries = this.outbox.where("op.aggregateId").equals(id);
      const first = await entries.clone().first(),
        draft = await this.drafts.get(id),
        remote = await this.remote.get(id);
      const remoteVersion = remote?.version ?? 0;
      if (
        !draft ||
        draft.draftId !== seen.draftId ||
        !first ||
        !["conflict", "rejected"].includes(first.state) ||
        first.op.operationId !== seen.operationId ||
        draft.version !== seen.localVersion ||
        remoteVersion !== seen.remoteVersion
      )
        throw new StaleResolution();
      const payload = corrected ?? draft.payload;
      const deleted = !!remote?.deletedAt;
      if (choice !== "remote" && deleted !== (choice === "restore"))
        throw new Error("Explicit restore required");
      await entries.delete();
      await this.drafts.delete(id);
      if (choice !== "remote")
        await this.append(
          {
            scope: scope(this.account),
            entity: draft.entity,
            aggregateId: id,
            baseVersion: remoteVersion,
            remoteVersion,
            draftId: null,
            deleted,
          },
          deleted
            ? "restore"
            : !payload
              ? "delete"
              : remote
                ? "update"
                : "create",
          payload,
        );
    });
  }
  // Only an explicit choice with a registered adapter can replace legacy data.
  async recover(
    id: string,
    headId: string,
    entity: string,
    type: Operation["type"],
    payload: Payload | null,
    remoteVersion: number,
  ) {
    return this.transaction("rw", this.tables, async () => {
      const queue = this.outbox.where("op.aggregateId").equals(id);
      const chain = await queue.clone().toArray(),
        draft = await this.drafts.get(id),
        remote = await this.remote.get(id);
      if (
        chain[0]?.state !== "incompatible" ||
        chain[0].op.operationId !== headId ||
        (remote?.version ?? 0) !== remoteVersion ||
        (remote && remote.entity !== entity)
      )
        throw new StaleResolution();
      await this.recovery.add({
        aggregateId: id,
        payload: draft?.payload,
        original: { draft, chain },
      });
      await queue.delete();
      await this.drafts.delete(id);
      return this.append(
        {
          scope: scope(this.account),
          entity,
          aggregateId: id,
          baseVersion: remoteVersion,
          remoteVersion,
          draftId: null,
          deleted: !!remote?.deletedAt,
        },
        type,
        payload,
      );
    });
  }
  async batch() {
    return this.transaction("rw", this.outbox, async () => {
      const batch: Entry[] = [];
      let size = 128;
      for (const entry of await this.outbox
        .where("[state+seq]")
        .between(["pending", 0], ["pending", Infinity])
        .limit(20)
        .toArray()) {
        const parsed = operationSchema.safeParse(entry.op);
        const reason = parsed.success
          ? problem(this.registry, parsed.data)
          : "invalid-data";
        if (reason && entry.seq) {
          if (entry.op.format !== 1 || reason === "unsupported")
            await this.outbox.update(entry.seq, { state: "incompatible" });
          else
            await this.outbox.update(entry.seq, {
              state: "rejected",
              result: {
                status: "rejected",
                record: null,
                operationId: entry.op.operationId,
                reason,
              },
            });
          continue;
        }
        size += new TextEncoder().encode(JSON.stringify(entry.op)).length + 1;
        if (size > 64000) break;
        batch.push(entry);
      }
      return batch;
    });
  }
  private async merge(row: SyncRecord) {
    if (
      !this.registry.has(row.entity) ||
      (row.payload && !validatePayload(this.registry, row.entity, row.payload))
    )
      throw new Error("Unsupported aggregate");
    if (((await this.remote.get(row.aggregateId))?.version ?? 0) < row.version)
      await this.remote.put(row);
  }
  applyPage(page: SyncPage, reset: boolean, signal?: AbortSignal) {
    return this.transaction("rw", this.remote, this.meta, async () => {
      signal?.throwIfAborted();
      if (reset) await this.remote.clear();
      for (const row of page.records) await this.merge(row);
      await this.meta.put(page.nextCursor, "cursor");
      signal?.throwIfAborted();
    });
  }
  acknowledge(batch: Entry[], results: SyncResult[], signal?: AbortSignal) {
    return this.transaction("rw", this.tables, async () => {
      signal?.throwIfAborted();
      if (results.length !== batch.length) throw new Error("Missing receipts");
      for (const [i, { op, seq }] of batch.entries()) {
        const r = results[i];
        if (
          !r ||
          !seq ||
          r.operationId !== op.operationId ||
          (r.record &&
            (r.record.aggregateId !== op.aggregateId ||
              r.record.entity !== op.entity)) ||
          (await this.outbox.get(seq))?.op.operationId !== op.operationId
        )
          throw new Error("Invalid receipt");
        if (r.record) await this.merge(r.record);
        if (r.status === "applied") {
          if (
            r.record?.version !== op.baseVersion + 1 ||
            canonical(r.record.payload) !== canonical(op.payload)
          )
            throw new Error("Invalid version");
          await this.meta.put(op.operationId, "ack:" + op.aggregateId);
          await this.outbox.delete(seq);
          const next = await this.outbox
            .where("op.aggregateId")
            .equals(op.aggregateId)
            .first();
          if (!next) await this.drafts.delete(op.aggregateId);
          else if (next.seq && next.state === "waiting")
            await this.outbox.update(next.seq, { state: "pending" });
        } else await this.outbox.update(seq, { state: r.status, result: r });
      }
      signal?.throwIfAborted();
    });
  }
}
