import { canonical, planSchema, type WireOperation } from "@mise/validation";
import type { Prisma } from "../generated/prisma/client.js";
export async function persistPlan(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  op: WireOperation,
  now: Date,
) {
  const id = op.aggregateId;
  const where = { workspaceId_id: { workspaceId, id } };
  const meta = {
    version: op.baseVersion + 1,
    updatedAt: now,
    deletedAt: op.payload ? null : now,
  };
  if (!op.payload) {
    await tx.mealPlan.update({ where, data: meta });
    return;
  }
  const { entries, snapshots, start, ...config } = planSchema.parse(op.payload);
  const parent = { workspaceId, planId: id };
  if (op.baseVersion) {
    // An update or restoration cannot silently replace the calendar or its slot identities.
    const saved = await tx.mealPlanEntry.findMany({
      where: parent,
      select: {
        id: true,
        date: true,
        meal: true,
        locked: true,
        snapshot: true,
      },
    });
    if (saved.length !== entries.length) return "invalid-data";
    const incoming = new Map(entries.map((e) => [e.id, e]));
    const locked = new Set<number>();
    for (const previous of saved) {
      const next = incoming.get(previous.id);
      if (
        !next ||
        previous.date.toISOString().slice(0, 10) !== next.date ||
        previous.meal !== next.meal
      )
        return "invalid-data";
      if (previous.locked) locked.add(previous.snapshot);
    }
    if (locked.size) {
      // Positions are revision-local. Read each shared snapshot only once,
      // including when the incoming operation explicitly unlocks a slot.
      const rows = await tx.planSnapshot.findMany({
        where: { ...parent, position: { in: [...locked] } },
        select: { position: true, data: true },
      });
      const original = new Map(
        rows.map((s) => [s.position, canonical(s.data)]),
      );
      const proposed = snapshots.map(canonical);
      for (const previous of saved) {
        if (!previous.locked) continue;
        const next = incoming.get(previous.id)!;
        if (original.get(previous.snapshot) !== proposed[next.snapshot])
          return "locked-entry";
      }
    }
  }
  // Tombstones are valid historical sources. An unconfirmed local dependency can be retried.
  const recipes = [...new Set(snapshots.map((s) => s.recipeId))];
  const ingredients = [
    ...new Set(
      snapshots.flatMap((s) => s.ingredients.map((i) => i.ingredientId)),
    ),
  ];
  if (
    (await tx.recipe.count({
      where: { workspaceId, isSide: false, id: { in: recipes } },
    })) !== recipes.length ||
    (await tx.ingredient.count({
      where: { workspaceId, id: { in: ingredients } },
    })) !== ingredients.length
  )
    return "missing-source";
  const data = { ...meta, ...config, start: new Date(start) };
  await tx.mealPlan.upsert({
    where,
    create: { workspaceId, id, ...data },
    update: data,
  });
  await tx.planSnapshot.deleteMany({ where: parent });
  await tx.planSnapshot.createMany({
    data: snapshots.map((data, position) => ({
      ...parent,
      data,
      position,
      recipeId: data.recipeId,
    })),
  });
  await tx.mealPlanEntry.createMany({
    data: entries.map((e) => ({ ...parent, ...e, date: new Date(e.date) })),
  });
}
