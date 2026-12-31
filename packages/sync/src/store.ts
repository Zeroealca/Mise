import { Dexie, liveQuery, type Table } from "dexie";
import {
  inventory,
  movementSchema,
  ingredientSchema,
  catalogLinks,
  recipeSchema,
  planSchema,
  shoppingSchema,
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
// Device-only labels. Never modify the serialized intent of an operation.
export type References = Record<string, { ingredientId: string; name: string }>;
type Draft = {
  rejectedMovement?: boolean;
  references?: References;
  updatedAt?: string;
  draftId: string;
  entity: string;
  aggregateId: string;
  payload: Operation["payload"];
  version: number;
};
// Follow only references carried by the operation. The queue itself also
// includes waiting successors, rejected heads and their recorded results.
function sources(op: Operation): string[] {
  if (!op.payload) return [];
  if (op.entity === "ingredient")
    return ingredientSchema.safeParse(op.payload).data?.aliasIds ?? [];
  if (op.entity === "recipe") {
    const r = recipeSchema.safeParse(op.payload).data;
    return r
      ? [...r.ingredients.map((i) => i.ingredientId), ...(r.sideIds ?? [])]
      : [];
  }
  if (op.entity === "plan")
    return (
      planSchema
        .safeParse(op.payload)
        .data?.snapshots.flatMap((s) => [
          s.recipeId,
          ...s.ingredients.map((i) => i.ingredientId),
        ]) ?? []
    );
  if (op.entity === "pantry") {
    const m = movementSchema.safeParse(op.payload).data;
    return m
      ? [
          ...m.lines.flatMap((l) =>
            l.purchase ? [l.ingredientId, l.purchase] : [l.ingredientId],
          ),
          ...(m.meal ? [m.meal.planId] : []),
          ...(m.reversal ? [m.reversal] : []),
        ]
      : [];
  }
  if (op.entity === "shopping") {
    const row = shoppingSchema.safeParse(op.payload).data;
    if (row)
      return row.ingredientId ? [row.planId, row.ingredientId] : [row.planId];
  }
  return [];
}
const personalKey = (a: Access) => a.user.id + ":" + a.workspace.id;
export const scope = (a: Access) =>
  personalKey(a) + ":" + a.workspace.role + ":" + a.workspace.membershipId;
export const deadline = (a: Access) =>
  Math.min(Date.parse(a.expiresAt), Date.parse(a.grantExpiresAt));
export function valid(a: Access | undefined): a is Access {
  return !!a && deadline(a) > Date.now();
}
export class Grants extends Dexie {
  declare access: Table<Access, string>;
  constructor() {
    super("mise-access");
    this.version(1).stores({ access: "" });
    this.version(2).stores({ access: "" });
    // Keep closing and the previous record until the first online validation.
    // Only protocol 3 grants with a committed generation may be mounted.
    this.version(3).stores({ access: "" });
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
    private readonly authorized: () => boolean = () => true,
  ) {
    super(
      "mise:" +
        personalKey(account) +
        (account.workspace.role === "MEMBER"
          ? ":" + account.workspace.membershipId
          : ""),
    );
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
  async blockedIngredients() {
    const entries = await this.outbox
      .where("state")
      .anyOf(["rejected", "conflict", "incompatible"])
      .toArray();
    return new Set(
      entries
        .filter((e) => e.op.entity === "ingredient" && e.op.type === "create")
        .map((e) => e.op.aggregateId),
    );
  }
  // Use the line UUID as key, even when several lines use the same ingredient.
  // A known name is display-only. Writes also require a valid local reference.
  private async captureReferences(payload: Payload, blocked?: Set<string>) {
    const references: References = {};
    for (const { id, ingredientId } of recipeSchema.parse(payload)
      .ingredients) {
      const item = await this.read(ingredientId);
      const parsed = ingredientSchema.safeParse(item?.payload);
      if (
        item?.entity !== "ingredient" ||
        !parsed.success ||
        blocked?.has(ingredientId)
      ) {
        if (blocked) throw new Error("missing-ingredient");
        continue;
      }
      references[id] = { ingredientId, name: parsed.data.name };
    }
    return references;
  }
  // Preserve pre-F3.1 drafts before a pull, reset or explicit decision
  // removes the only catalog entry they could still resolve.
  private async preserveReferences() {
    if (this.registry !== entities) return;
    for (const draft of await this.drafts.toArray()) {
      if (draft.entity !== "recipe" || draft.references || !draft.payload)
        continue;
      const result = recipeSchema.safeParse(draft.payload);
      if (!result.success) continue;
      const references = await this.captureReferences(result.data);
      await this.drafts.update(draft.aggregateId, { references });
    }
  }
  visible() {
    return this.transaction("r", this.remote, this.drafts, async () => {
      const rows = new Map<string, SyncRecord | Draft>();
      for (const row of [
        ...(await this.remote.toArray()),
        ...(await this.drafts.toArray()),
      ])
        if (!("rejectedMovement" in row && row.rejectedMovement))
          rows.set(row.aggregateId, row);
      return [...rows.values()].filter((row) => row.payload);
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
  async edit(id: string): Promise<{
    context: EditContext;
    payload: Payload | null;
    references?: References;
  }> {
    return this.transaction("r", this.drafts, this.remote, async () => {
      const draft = await this.drafts.get(id),
        remote = await this.remote.get(id);
      const row = draft ?? remote;
      if (!row) throw new Error("Missing aggregate");
      if (draft && !draft.draftId) throw new Error("Incompatible draft");
      const references =
        draft?.references ??
        (this.registry === entities && row.entity === "recipe" && row.payload
          ? await this.captureReferences(row.payload)
          : undefined);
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
        ...(references ? { references } : {}),
        payload: row.payload,
      };
    });
  }
  // Reuse only inside this import transaction, after the catalog is complete.
  async restoreMovements(
    rows: { id: string; data: Payload }[],
    authorized: () => boolean,
  ) {
    if (!rows.length) return;
    await this.transaction("rw", this.tables, async () => {
      this.assertActive();
      if (this.account.workspace.role !== "OWNER" || !authorized())
        throw new Error("forbidden");
      const state = inventory(await this.visible());
      for (const { id, data } of rows) {
        if (!authorized() || data.restored !== true || (await this.read(id)))
          throw new RangeError();
        await this.append(
          { ...this.create("pantry"), aggregateId: id },
          "create",
          data,
          undefined,
          state,
        );
      }
      this.assertActive();
      if (!authorized()) throw new Error("forbidden");
    });
  }
  private async append(
    context: EditContext,
    type: Operation["type"],
    payload: Payload | null,
    conversionId?: string,
    restoreState?: ReturnType<typeof inventory>,
  ) {
    const { aggregateId, baseVersion, entity } = context;
    if (
      context.scope !== scope(this.account) ||
      context.deleted !== (type === "restore")
    )
      throw new Error("Invalid edit context");
    const aliases =
      entity === "ingredient" && this.registry === entities
        ? ingredientSchema.safeParse(payload).data?.aliasIds
        : undefined;
    const aliasVersions: Record<string, number> = {};
    for (const id of aliases ?? []) {
      const row = await this.read(id);
      if (row?.entity !== "ingredient" || !row.payload)
        throw new Error("missing-ingredient");
      aliasVersions[id] = row.version;
    }
    const op = operationSchema.parse({
      ...(aliases ? { aliasVersions } : {}),
      ...(conversionId ? { conversionId } : {}),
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
    if (entity === "pantry" && this.registry === entities) {
      const state = restoreState ?? inventory(await this.visible());
      const m = movementSchema.parse(payload);
      if (m.restored && this.account.workspace.role !== "OWNER")
        throw new Error("forbidden");
      if (!m.restored)
        for (const l of m.lines)
          if (
            l.minimum !== undefined &&
            (state.stock.get(state.key(l.ingredientId, l.unit))?.revision ??
              null) !== m.previousMinimum
          )
            throw new Error("stale-stock");
      if (m.order !== state.order) throw new Error("stale-stock");
      state.apply(aggregateId, m);
    }
    if (entity === "recipe" && this.registry === entities) {
      const value = recipeSchema.nullable().parse(payload);
      if (
        !value?.isSide &&
        (await this.visible()).some(
          (r) =>
            r.entity === "recipe" &&
            recipeSchema.parse(r.payload).sideIds?.includes(aggregateId),
        )
      )
        throw new Error("in-use");
      for (const id of value?.sideIds ?? []) {
        const target = await this.read(id);
        if (
          id === aggregateId ||
          target?.entity !== "recipe" ||
          !recipeSchema.safeParse(target.payload).data?.isSide
        )
          throw new Error("missing-side");
      }
    }
    if (entity === "ingredient" && this.registry === entities) {
      const rows = await this.visible();
      if (
        !payload &&
        rows.some(
          (r) =>
            r.entity === "pantry" &&
            movementSchema
              .parse(r.payload)
              .lines.some((l) => l.ingredientId === aggregateId),
        )
      )
        throw new Error("in-use");
      const items = rows
        .filter((r) => r.entity === "ingredient")
        .map((r) => ({
          id: r.aggregateId,
          data: ingredientSchema.parse(r.payload),
        }));
      const previous = items.find((r) => r.id === aggregateId)?.data;
      const next = ingredientSchema.nullable().parse(payload);
      if (
        items.some((r) => r.data.aliasIds?.includes(aggregateId)) ||
        previous?.aliasIds?.some((a) => !next?.aliasIds?.includes(a))
      )
        throw new Error("in-use");
      if (next?.aliasIds)
        catalogLinks([
          ...items.filter((r) => r.id !== aggregateId),
          { id: aggregateId, data: next },
        ]);
      if (
        payload &&
        rows.some(
          (r) =>
            r.entity === "ingredient" &&
            r.aggregateId !== aggregateId &&
            r.payload?.normalizedName === payload.normalizedName,
        )
      )
        throw new Error("duplicate");
      if (
        !payload &&
        rows.some(
          (r) =>
            r.entity === "recipe" &&
            recipeSchema
              .parse(r.payload)
              .ingredients.some((i) => i.ingredientId === aggregateId),
        )
      )
        throw new Error("in-use");
    }
    const references =
      entity === "recipe" && payload && this.registry === entities
        ? await this.captureReferences(payload, await this.blockedIngredients())
        : undefined;
    await this.drafts.put({
      ...(references ? { references } : {}),
      updatedAt: new Date().toISOString(),
      draftId: op.operationId,
      entity,
      aggregateId: op.aggregateId,
      payload: op.payload,
      version: baseVersion + 1,
    });
    await this.outbox.add({ op, state: dependency ? "waiting" : "pending" });
    this.assertActive();
    return op;
  }
  assertActive() {
    if (!this.authorized())
      throw new DOMException("Access changed", "AbortError");
  }

  // Same owner database, new authorization. Never change an operation to
  // match the new server revision. Review gates the entire dependency graph.
  private async currentReview() {
    const account: Access & { generation?: string } = this.account;
    const id = account.workspace.membershipId;
    if (
      account.workspace.role !== "OWNER" ||
      (await this.meta.get("review")) !== id ||
      (await this.meta.get("owner")) !== id
    )
      return null;
    const queue = await this.outbox.toArray();
    const dependencies = queue.map((e) => sources(e.op));
    const ids = [
      ...new Set([
        ...queue.map((e) => e.op.aggregateId),
        ...dependencies.flat(),
      ]),
    ];
    const rows = await this.remote.bulkGet(ids);
    const records = new Map(ids.map((key, index) => [key, rows[index]]));
    // Keep this canonical value in memory only. No digest, network or
    // non-IDB async work inside the transaction that releases the gate.
    const revision = canonical({
      scope: scope(account),
      context: account.context,
      generation: account.generation,
      queue,
      versions: ids.map((key) => [key, records.get(key)?.version ?? 0]),
    });
    const items = queue.map(({ op, state }, i) => {
      const row = records.get(op.aggregateId);
      const label = op.payload?.name ?? row?.payload?.name;
      return {
        entity: op.entity,
        name: typeof label === "string" ? label : "",
        state,
        base: op.baseVersion,
        remote: row?.version ?? 0,
        dependencies: dependencies[i]!.length > 0 || state === "waiting",
      };
    });
    return {
      revision,
      items,
      count: items.length,
      changed: items.filter(
        (item) => item.state === "pending" && item.base !== item.remote,
      ).length,
    };
  }
  review() {
    return this.transaction("r", this.meta, this.remote, this.outbox, () =>
      this.currentReview(),
    );
  }
  async resume(seen: { revision: string }) {
    await this.transaction(
      "rw",
      this.meta,
      this.remote,
      this.outbox,
      async () => {
        this.assertActive();
        const current = await this.currentReview();
        if (!current || current.revision !== seen.revision)
          throw new StaleResolution();
        await this.meta.delete("review");
        this.assertActive();
      },
    );
  }
  async write(
    context: EditContext,
    type: Operation["type"],
    payload: Payload | null,
    conversionId?: string,
  ) {
    const result = await this.transaction("rw", this.tables, async () => {
      this.assertActive();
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
      return this.append(context, type, payload, conversionId);
    });
    if (!result)
      throw new StaleEdit("La edición cambió. Se conservó una copia local.");
    return result;
  }
  // Resolution supersedes the chain only after explicit confirmation of both revisions.
  resolve(
    id: string,
    choice: "local" | "remote" | "restore" | "discard",
    seen: Revision,
    corrected?: Payload,
  ) {
    return this.transaction("rw", this.tables, async () => {
      this.assertActive();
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
      if ((choice === "remote" && !remote) || (choice === "discard" && remote))
        throw new StaleResolution();
      const replace = choice === "local" || choice === "restore";
      if (!replace && draft.entity === "ingredient")
        await this.preserveReferences();
      if (choice === "discard") {
        await this.recovery.add({
          aggregateId: id,
          payload: draft.payload,
          original: { draft, chain: await entries.clone().toArray() },
        });
      }
      if (replace && deleted !== (choice === "restore"))
        throw new Error("Explicit restore required");
      await entries.delete();
      await this.drafts.delete(id);
      if (replace)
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
      this.assertActive();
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
      this.assertActive();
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
      let size = 192;
      for (const entry of await this.outbox
        .where("[state+seq]")
        .between(["pending", 0], ["pending", Infinity])
        .limit(20)
        .toArray()) {
        // Never split a conversion at a batch boundary. A predecessor can
        // still be awaiting acknowledgement on the main recipe.
        if (entry.op.conversionId) {
          if (batch.length) break;
          const group = await this.outbox
            .filter((e) => e.op.conversionId === entry.op.conversionId)
            .toArray();
          if (group.length >= 2 && group.every((e) => e.state === "pending"))
            return group;
          if (group.length === 1 && entry.seq)
            await this.outbox.update(entry.seq, {
              state: "rejected",
              result: {
                operationId: entry.op.operationId,
                status: "rejected",
                record: null,
                reason: "conversion",
              },
            });
          continue;
        }
        // A second offline edit to a purchase or plan may still be waiting
        // for the receipt of the first. Do not send its movement ahead of it.
        if (entry.op.entity === "pantry" && batch.length) {
          const dependencies = new Set(sources(entry.op));
          const blocked = batch.filter((e) =>
            dependencies.has(e.op.aggregateId),
          );
          if (
            blocked.length &&
            (await this.outbox
              .where("op.aggregateId")
              .anyOf(blocked.map((e) => e.op.aggregateId))
              .filter((e) => e.state === "waiting" && e.seq! < entry.seq!)
              .first())
          )
            break;
        }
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
        if (entry.op.entity === "plan") {
          if (!batch.length) batch.push(entry);
          break;
        }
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
    return this.transaction(
      "rw",
      this.remote,
      this.meta,
      this.drafts,
      async () => {
        this.assertActive();
        signal?.throwIfAborted();
        if (
          reset ||
          page.records.some((r) => r.entity === "ingredient" && r.deletedAt)
        )
          await this.preserveReferences();
        if (reset) await this.remote.clear();
        for (const row of page.records) await this.merge(row);
        await this.meta.put(page.nextCursor, "cursor");
        this.assertActive();
        signal?.throwIfAborted();
      },
    );
  }
  acknowledge(batch: Entry[], results: SyncResult[], signal?: AbortSignal) {
    return this.transaction("rw", this.tables, async () => {
      this.assertActive();
      signal?.throwIfAborted();
      if (results.length !== batch.length) throw new Error("Missing receipts");
      if (
        results.some(
          (r) => r.record?.entity === "ingredient" && r.record.deletedAt,
        )
      )
        await this.preserveReferences();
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
        } else {
          if (op.entity === "pantry")
            await this.drafts.update(op.aggregateId, {
              rejectedMovement: true,
            });
          await this.outbox.update(seq, { state: r.status, result: r });
        }
      }
      this.assertActive();
      signal?.throwIfAborted();
    });
  }
}
