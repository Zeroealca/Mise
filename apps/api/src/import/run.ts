import { retryTransaction, resolveActive } from "../workspaces/active.js";
import { NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  categories,
  normalizeName,
  catalogLinks,
  operationSchema,
  problem,
  entities,
  recipeSchema,
  missingRecipeInfo,
  ingredientSchema,
  type Operation,
} from "@mise/validation";
import { stagingSchema, workspaceIdSchema } from "@mise/validation/import";
import type { PrismaService } from "../database/prisma.module.js";
import { SyncService } from "../sync/sync.service.js";
import { key, parseLines } from "./normalize.js";

function similar(a: string, b: string) {
  const words = (s: string) =>
    new Set(
      key(s)
        .split(" ")
        .filter((w) => w.length > 2 && w !== "con"),
    );
  const x = words(a),
    y = words(b);
  return (
    key(a) !== key(b) &&
    ([...x].filter((w) => y.has(w)).length >= Math.max(x.size, y.size) * 0.6 ||
      key(a).includes(key(b)) ||
      key(b).includes(key(a)))
  );
}
export async function runImport(
  db: PrismaService,
  id: string,
  input: unknown,
  apply: boolean,
) {
  const workspaceId = workspaceIdSchema.parse(id);
  const { recipes } = stagingSchema.parse(input);
  const sync = new SyncService(db);
  return retryTransaction(
    db,
    async (tx) => {
      if (!apply) await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const { personalOwnerId: actor } = await tx.workspace.findUniqueOrThrow({
        where: { id: workspaceId },
        select: { personalOwnerId: true },
      });
      if (!actor) throw Error("owner");
      const active = await resolveActive(tx, actor, apply ? true : "preview");
      if (active.id !== workspaceId || active.role !== "OWNER")
        throw new NotFoundException();
      const where = { workspaceId, deletedAt: null };
      const existing = await tx.recipe.findMany({
        where,
        select: {
          name: true,
          categories: true,
          pendingReview: true,
          ingredients: { select: { unit: true } },
          _count: { select: { steps: true } },
        },
      });
      const catalog = await tx.ingredient.findMany({
        where,
        select: { id: true, normalizedName: true, name: true, aliasIds: true },
      });
      const roots = catalogLinks(
        catalog.map((i) => ({
          id: i.id,
          data: { ...i, normalizedName: i.normalizedName! },
        })),
      );
      const ids = new Map(
        catalog.map((i) => [i.normalizedName, roots.get(i.id)!]),
      );
      const reused = new Set<string>(),
        created: string[] = [],
        ops: Operation[] = [];
      const seen = new Set<string>();
      function operation(entity: string, payload: unknown) {
        return operationSchema.parse({
          operationId: randomUUID(),
          aggregateId: randomUUID(),
          type: "create",
          format: 1,
          baseVersion: 0,
          entity,
          payload,
        });
      }
      const rows = recipes.map((r, index) => {
        const { name, category, source } = r;
        const row = { name, category: categories[category], source };
        const identity = category + " " + key(name);
        const match = existing.find(
          (e) => key(e.name) === key(name) && e.categories.includes(category),
        );
        if (match)
          return {
            ...row,
            status: "existente",
            match: { name: match.name, categories: match.categories },
            incomplete:
              !!match.pendingReview ||
              !match._count.steps ||
              !match.ingredients.length ||
              match.ingredients.some((i) => i.unit === "pending"),
          };
        if (seen.has(identity)) return { ...row, status: "duplicada" };
        const similarities = [
          ...new Set(
            [...existing, ...recipes.slice(0, index)]
              .filter((e) => similar(name, e.name))
              .map((e) => e.name),
          ),
        ];
        const { lines, issues } = parseLines(r.ingredientsRaw, name);
        const steps =
          r.preparationRaw
            ?.split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean) ?? [];

        if (
          /\b(pollo|pavo)\b/.test(key(name)) &&
          !key(name).includes("pescado") &&
          lines.some((l) => l.name === "Pescado")
        )
          issues.push("Revisar si el pescado corresponde al nombre del plato");
        const pendingReview = issues.join("\n");
        const start = ops.length;
        const added: string[] = [];
        const used: string[] = [];
        function reject(reason: string) {
          ops.length = start;
          for (const name of added) ids.delete(normalizeName(name));
          return { ...row, status: "rechazada", reason };
        }
        const ingredients = lines.map(
          ({ name, unit, quantity, note }, position) => {
            const normalizedName = normalizeName(name);
            let ingredientId = ids.get(normalizedName);
            if (!ingredientId) {
              const op = operation(
                "ingredient",
                ingredientSchema.parse({ name, normalizedName }),
              );
              if (problem(entities, op)) throw Error("ingredient");
              ops.push(op);
              ingredientId = op.aggregateId;
              ids.set(normalizedName, ingredientId);
              added.push(name);
            } else if (catalog.some((i) => i.id === ingredientId))
              used.push(name);
            return {
              id: randomUUID(),
              position,
              ingredientId,
              unit,
              quantity,
              note,
            };
          },
        );
        const parsed = recipeSchema.safeParse({
          name,
          categories: [category],
          portions: r.suggestedServings,
          ...(pendingReview ? { pendingReview } : {}),
          calories: null,
          ingredients,
          steps: steps.map((instruction, position) => ({
            id: randomUUID(),
            position,
            instruction,
          })),
        });
        if (!parsed.success)
          return reject(
            parsed.error.issues
              .map((i) => i.path.join(".") + " (" + i.code + ")")
              .join(", "),
          );
        const recipe = parsed.data;
        const op = operation("recipe", recipe);
        const error = problem(entities, op);
        if (error) return reject(error);
        ops.push(op);
        seen.add(identity);
        created.push(...added);
        used.forEach((n) => reused.add(n));
        const missing = missingRecipeInfo(recipe);
        return {
          ...row,
          status: "nueva",
          missing,
          issues,
          similarities,
          lines,
          steps,
          portions: recipe.portions,
        };
      });
      const blocked = rows.some((r) => r.status === "rechazada");
      if (apply && !blocked && ops.length) {
        const results = await sync.pushInTransaction(
          tx,
          actor,
          workspaceId,
          ops,
          { membershipId: active.membershipId },
        );
        if (results.some((r) => r.status !== "applied"))
          throw Error("rollback");
      }
      const count = (status: string) =>
        rows.filter((r) => r.status === status).length;
      const drafts = rows.filter((r) => "missing" in r && r.missing.length);
      const byCategory = Object.entries(categories).map(([category, label]) => {
        const group = rows.filter((r) => r.category === label);
        return {
          category,
          total: group.length,
          existing: group.filter((r) => r.status === "existente").length,
          newRecipes: group.filter((r) => r.status === "nueva").length,
          drafts: drafts.filter((r) => r.category === label).length,
          duplicates: group.filter((r) => r.status === "duplicada").length,
          existingDrafts: group.filter((r) => "incomplete" in r && r.incomplete)
            .length,
          rejected: group.filter((r) => r.status === "rechazada").length,
        };
      });
      return {
        byCategory,
        workspaceId,
        mode: apply ? "apply" : "dry-run",
        defaultPortions: 2,
        total: rows.length,
        existing: count("existente"),
        duplicates: count("duplicada"),
        pending: drafts.length,
        newRecipes: count("nueva"),
        reused: [...reused],
        created,
        predictedEvents: ops.length,
        blocked,
        rejected: count("rechazada"),
        events: apply && !blocked ? ops.length : 0,
        similarRows: rows.filter(
          (r) => "similarities" in r && r.similarities.length,
        ).length,
        reusedCount: reused.size,
        createdCount: created.length,
        rows,
      };
    },
    {
      isolationLevel: apply ? "ReadCommitted" : "RepeatableRead",
      timeout: 180000,
    },
  );
}
