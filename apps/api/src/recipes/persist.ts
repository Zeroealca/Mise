import {
  movementSchema,
  recipeSchema,
  catalogLinks,
  ingredientSchema,
  type WireOperation,
} from "@mise/validation";
import { movements } from "../pantry.js";
import type { Prisma } from "../generated/prisma/client.js";

// Caller holds the workspace lock. Business rejections must precede all writes.
export async function persist(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  op: WireOperation,
  now: Date,
) {
  const { aggregateId: id, payload, entity } = op;
  const key = { workspaceId, id },
    where = { workspaceId_id: key };
  const meta = {
    version: op.baseVersion + 1,
    updatedAt: now,
    deletedAt: payload ? null : now,
  };
  if (entity === "ingredient") {
    const live = { workspaceId, deletedAt: null };
    const aliases = ingredientSchema.nullable().parse(payload)?.aliasIds ?? [];
    const previous = await tx.ingredient.findUnique({ where });
    if (
      previous?.aliasIds.some((a) => !aliases.includes(a)) ||
      (await tx.ingredient.findFirst({
        where: {
          ...live,
          id: { not: id },
          aliasIds: { hasSome: [id, ...aliases] },
        },
      }))
    )
      return "in-use";
    if (
      aliases.includes(id) ||
      (aliases.length &&
        (await tx.ingredient.count({
          where: { ...live, id: { in: aliases } },
        })) !== aliases.length)
    )
      return "invalid-data";
    if (aliases.length) {
      const rows = await tx.ingredient.findMany({ where: live });
      if (
        aliases.some(
          (a) =>
            rows.find((r) => r.id === a)?.version !== op.aliasVersions?.[a],
        )
      )
        return "alias-changed";
      try {
        catalogLinks([
          ...rows
            .filter((r) => r.id !== id)
            .map((r) => ({
              id: r.id,
              data: { ...r, normalizedName: r.normalizedName! },
            })),
          { id, data: ingredientSchema.parse(payload) },
        ]);
      } catch {
        return "invalid-data";
      }
    }
    if (!payload) {
      if (
        (await movements(tx, workspaceId)).some((r) =>
          movementSchema
            .parse(r.payload)
            .lines.some((l) => l.ingredientId === id),
        )
      )
        return "in-use";
      if (
        await tx.recipeIngredient.findFirst({
          where: { workspaceId, ingredientId: id, recipe: { deletedAt: null } },
        })
      )
        return "in-use";
      await tx.ingredient.update({
        where,
        data: { ...meta, normalizedName: null },
      });
    } else {
      const data = { ...ingredientSchema.parse(payload), ...meta };
      if (
        await tx.ingredient.findFirst({
          where: {
            workspaceId,
            normalizedName: data.normalizedName,
            id: { not: id },
          },
        })
      )
        return "duplicate";
      await tx.ingredient.upsert({
        where,
        create: { ...key, ...data },
        update: data,
      });
    }
  }
  if (entity === "recipe") {
    const incoming = recipeSchema.nullable().parse(payload);
    if (
      incoming &&
      op.baseVersion &&
      (await tx.recipe.findUnique({ where, select: { isSide: true } }))
        ?.isSide !== Boolean(incoming.isSide)
    )
      return "invalid-data";
    const live = { workspaceId, deletedAt: null };
    if (
      !incoming?.isSide &&
      (await tx.recipe.findFirst({ where: { ...live, sideIds: { has: id } } }))
    )
      return "in-use";
    if (
      incoming?.sideIds &&
      (incoming.sideIds.includes(id) ||
        (await tx.recipe.count({
          where: { ...live, isSide: true, id: { in: incoming.sideIds } },
        })) !== incoming.sideIds.length)
    )
      return "invalid-data";
    if (!payload) {
      await tx.recipe.update({ where, data: meta });
      return;
    }
    const {
      isSide = false,
      sideIds = [],
      sections = [],
      ingredients,
      steps,
      calories,
      pendingReview,
      ...fields
    } = recipeSchema.parse(payload);
    const ids = [...new Set(ingredients.map((i) => i.ingredientId))];
    if (
      (await tx.ingredient.count({
        where: { workspaceId, id: { in: ids }, deletedAt: null },
      })) !== ids.length
    )
      return "missing-ingredient";
    const data = {
      ...fields,
      isSide,
      sideIds,
      pendingReview: pendingReview ?? null,
      calories: calories ?? null,
      ...meta,
    };
    await tx.recipe.upsert({
      where,
      create: { ...key, ...data },
      update: data,
    });
    const parent = { workspaceId, recipeId: id };
    await tx.recipeIngredient.deleteMany({ where: parent });
    await tx.recipeStep.deleteMany({ where: parent });
    await tx.recipeSection.deleteMany({ where: parent });
    if (sections.length)
      await tx.recipeSection.createMany({
        data: sections.map((s) => ({ ...parent, ...s })),
      });
    await tx.recipeIngredient.createMany({
      data: ingredients.map(({ note, ...i }) => ({
        ...parent,
        ...i,
        note: note ?? null,
      })),
    });
    await tx.recipeStep.createMany({
      data: steps.map((s) => ({ ...parent, ...s })),
    });
  }
}
