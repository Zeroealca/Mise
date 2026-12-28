import {
  recipeSchema,
  ingredientSchema,
  type WireOperation,
} from "@mise/validation";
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
    if (!payload) {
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
    if (!payload) {
      await tx.recipe.update({ where, data: meta });
      return;
    }
    const {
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
