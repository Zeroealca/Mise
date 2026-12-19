import { createHash } from "node:crypto";
import {
  shoppingSchema,
  shoppingId,
  listKey,
  productKey,
  calendar,
  type WireOperation,
} from "@mise/validation";
import type { Prisma } from "../generated/prisma/client.js";
const derive = (key: string) =>
  shoppingId(createHash("sha256").update(key).digest("hex"));
export async function persistShopping(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  op: WireOperation,
  now: Date,
) {
  const key = { workspaceId, id: op.aggregateId },
    where = { workspaceId_id: key };
  const previous = await tx.shoppingItem.findUnique({ where });
  const meta = {
    version: op.baseVersion + 1,
    updatedAt: now,
    deletedAt: op.payload ? null : now,
  };
  if (!op.payload) {
    if (!previous || shoppingSchema.parse(previous.data).ingredientId)
      return "invalid-data";
    await tx.shoppingItem.update({ where, data: meta });
    return;
  }
  const data = shoppingSchema.parse(op.payload);
  const { planId, listId, start, end, ingredientId } = data;
  const plan = await tx.mealPlan.findUnique({
    where: { workspaceId_id: { workspaceId, id: planId } },
    select: { start: true, weeks: true, deletedAt: true },
  });
  if (!plan || plan.deletedAt) return "missing-source";
  const first = plan.start.toISOString().slice(0, 10);
  if (
    start < first ||
    end > calendar(first, plan.weeks * 7 - 1) ||
    derive(listKey(planId, start, end)) !== listId ||
    (ingredientId && derive(productKey(data)) !== key.id) ||
    (previous &&
      (previous.listId !== listId ||
        shoppingSchema.parse(previous.data).ingredientId !== ingredientId))
  )
    return "invalid-data";
  if (
    ingredientId &&
    !(await tx.ingredient.findUnique({
      where: { workspaceId_id: { workspaceId, id: ingredientId } },
    }))
  )
    return "missing-source";
  await tx.shoppingItem.upsert({
    where,
    create: { ...key, planId, listId, data, ...meta },
    update: { data, ...meta },
  });
}
