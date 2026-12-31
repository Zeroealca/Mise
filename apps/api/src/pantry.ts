import {
  inventory,
  planSchema,
  eventSchema,
  consumption,
  canonical,
  purchaseMeasure,
  normalizeName,
  movementSchema,
  shoppingSchema,
  balance,
  addAmounts,
  type WireOperation,
} from "@mise/validation";
import type { Prisma } from "./generated/prisma/client.js";
type Tx = Prisma.TransactionClient;
export function movements(tx: Tx, workspaceId: string, first = false) {
  return tx.$queryRaw<
    { entity: string; aggregateId: string; payload: unknown }[]
  >`SELECT 'pantry' AS entity,"aggregateId",payload->'value' AS payload FROM sync_events WHERE "workspaceId"=${workspaceId}::uuid AND payload->>'entity'='pantry' ORDER BY cursor LIMIT ${first ? 1 : null}`;
}
// The workspace write lock serializes validation and insertion into sync_events.
export async function persistPantry(
  tx: Tx,
  workspaceId: string,
  op: WireOperation,
  owner: boolean,
) {
  const m = movementSchema.parse(op.payload);
  const ingredients = await tx.ingredient.findMany({
    where: { workspaceId, deletedAt: null },
  });
  const rows = [
    ...ingredients.map(({ id, name, normalizedName, aliasIds }) => ({
      entity: "ingredient",
      aggregateId: id,
      payload: {
        name,
        normalizedName,
        ...(aliasIds.length ? { aliasIds } : {}),
      },
    })),
    ...(await movements(tx, workspaceId)),
  ];
  const state = inventory(rows);

  // Restoring an owner's backup replays historical deltas. The recipe, plan or
  // purchase may have changed or disappeared. Only live local ingredients count.
  if (m.restored && !owner) return "forbidden";
  if (m.meal && !m.restored) {
    const { planId, entryId, people } = m.meal;
    const row = await tx.syncEvent.findFirst({
      where: { workspaceId, aggregateId: planId },
      orderBy: { version: "desc" },
    });
    const event = eventSchema.safeParse(row?.payload).data;
    const plan =
      event?.entity === "plan" && planSchema.safeParse(event.value).data;
    if (!plan) return "missing-source";
    const entry = plan.entries.find((e) => e.id === entryId);
    if (!entry) return "missing-source";
    const expected = consumption(state, plan, entry, people).flatMap((r) =>
      r.line ? [r.line] : [],
    );
    if (canonical(expected) !== canonical(m.lines)) return "meal-changed";
  }
  const ids = m.lines.flatMap((l) => (l.purchase ? [l.purchase] : []));
  if (ids.length && !m.restored) {
    const items = await tx.shoppingItem.findMany({
      where: { workspaceId, id: { in: ids }, deletedAt: null },
    });
    for (const l of m.lines) {
      const row = shoppingSchema.safeParse(
        items.find((i) => i.id === l.purchase)?.data,
      ).data;
      if (!row || row.excluded) return "invalid-purchase";
      const measure = purchaseMeasure(row);
      const manual = ingredients.find(
        (i) => i.normalizedName === normalizeName(row.name),
      );
      const source = row.ingredientId ?? (manual && state.roots.get(manual.id));
      if (
        !measure ||
        source !== l.ingredientId ||
        measure.unit !== l.unit ||
        balance(addAmounts(l.quantity, l.total!), measure.quantity) !== "0"
      )
        return "invalid-purchase";
    }
  }
  try {
    if (m.order > state.order + 5000) return "missing-movement";
    if (!m.restored)
      for (const l of m.lines)
        if (
          l.minimum !== undefined &&
          (state.stock.get(state.key(l.ingredientId, l.unit))?.revision ??
            null) !== m.previousMinimum
        )
          return "minimum-changed";
    state.apply(op.aggregateId, m);
    if (m.order < state.order)
      inventory([
        ...rows,
        { entity: "pantry", aggregateId: op.aggregateId, payload: m },
      ]);
  } catch (e) {
    return e instanceof Error ? e.message : "invalid-data";
  }
}
