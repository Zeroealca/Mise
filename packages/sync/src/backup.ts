import {
  backupSchema,
  entities,
  problem,
  shoppingId,
  listKey,
  productKey,
  normalizeName,
  canonical,
  type Payload,
  type Backup,
} from "@mise/validation";
import type { LocalStore } from "./store.js";
export async function deriveId(key: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
  );
  return shoppingId(
    Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(""),
  );
}
const uuid = () => crypto.randomUUID();
export const maxBackup = 10000000;
function requireOwner(db: LocalStore) {
  db.assertActive();
  if (db.account.workspace.role !== "OWNER") throw new Error("Owner required");
}
export async function exportBackup(db: LocalStore) {
  requireOwner(db);
  const rows = await db.visible();
  const collect = (entity: string) =>
    rows
      .filter((r) => r.entity === entity)
      .map((r) => ({ id: r.aggregateId, data: r.payload }));
  const active = new Set(rows.map((r) => r.aggregateId));
  const plans = collect("plan"),
    shopping = collect("shopping").filter((r) =>
      active.has(String(r.data?.planId)),
    );
  const ingredients = new Set<string>(),
    recipes = new Set<string>();
  for (const { data } of plans) {
    const snapshots = data!
      .snapshots as Backup["plans"][number]["data"]["snapshots"];
    for (const s of snapshots) {
      recipes.add(s.recipeId);
      for (const i of s.ingredients) ingredients.add(i.ingredientId);
    }
  }
  for (const r of shopping)
    if (r.data?.ingredientId) ingredients.add(String(r.data.ingredientId));
  const text = JSON.stringify({
    format: "mise-workspace-v1",
    ingredients: collect("ingredient"),
    recipes: collect("recipe"),
    plans,
    shopping,
    pantry: collect("pantry"),
    archivedIngredients: [...ingredients].filter((i) => !active.has(i)),
    archivedRecipes: [...recipes].filter((i) => !active.has(i)),
  });
  await parseBackup(text);
  requireOwner(db);
  return text;
}
export async function parseBackup(text: string) {
  if (new TextEncoder().encode(text).length > maxBackup)
    throw new RangeError("10 MB");
  const raw: unknown = JSON.parse(text);
  if (raw && typeof raw === "object") {
    const data = raw as Record<string, unknown>;
    const total = [
      "ingredients",
      "recipes",
      "plans",
      "shopping",
      "pantry",
      "archivedIngredients",
      "archivedRecipes",
    ].reduce(
      (sum, key) => sum + (Array.isArray(data[key]) ? data[key].length : 0),
      0,
    );
    if (total > 5000) throw new RangeError("5000 registros");
  }
  const b = backupSchema.parse(raw);
  if (canonical(raw) !== canonical(b)) throw new RangeError();
  for (const { id, data: r } of b.shopping) {
    if (
      (await deriveId(listKey(r.planId, r.start, r.end))) !== r.listId ||
      (r.ingredientId && (await deriveId(productKey(r))) !== id)
    )
      throw new RangeError();
  }
  return b;
}
type Creation = { entity: string; id: string; data: Payload; archive: boolean };
export async function preview(db: LocalStore, text: string) {
  requireOwner(db);
  const b = await parseBackup(text);
  const ids = new Map<string, string>();
  function remap(id: string) {
    if (!ids.has(id)) ids.set(id, uuid());
    return ids.get(id)!;
  }
  const rows: Creation[] = [];
  function add(entity: string, id: string, data: Payload, archive = false) {
    if (
      problem(entities, {
        entity,
        aggregateId: id,
        payload: data,
        baseVersion: 0,
        operationId: uuid(),
        format: 1,
        type: "create",
      })
    )
      throw new RangeError();
    rows.push({ entity, id, data, archive });
  }
  const used = new Set(
    (await db.visible())
      .filter((r) => r.entity === "ingredient")
      .map((r) => String(r.payload?.normalizedName)),
  );
  const renamed: string[] = [];
  const ordered: typeof b.ingredients = [];
  const remaining = new Map(b.ingredients.map((r) => [r.id, r]));
  while (remaining.size) {
    for (const [id, row] of remaining)
      if (!row.data.aliasIds?.some((a) => remaining.has(a))) {
        ordered.push(row);
        remaining.delete(id);
      }
  }
  for (const { id, data } of ordered) {
    let name = data.name,
      n = 1;
    while (used.has(normalizeName(name)))
      name =
        Array.from(data.name).slice(0, 50).join("") + " (copia " + n++ + ")";
    if (name !== data.name) renamed.push(name);
    used.add(normalizeName(name));
    add("ingredient", remap(id), {
      name,
      normalizedName: normalizeName(name),
      ...(data.aliasIds ? { aliasIds: data.aliasIds.map(remap) } : {}),
    });
  }
  // Historical foreign keys must exist even when their active sources are gone.
  for (const id of b.archivedIngredients) {
    const name = "Archivo " + remap(id);
    add(
      "ingredient",
      remap(id),
      { name, normalizedName: normalizeName(name) },
      true,
    );
  }
  for (const id of b.archivedRecipes)
    add(
      "recipe",
      remap(id),
      {
        name: "Archivo " + remap(id),
        portions: 1,
        calories: null,
        categories: ["BREAKFAST"],
        ingredients: [],
        steps: [],
      },
      true,
    );
  function links(r: Backup["recipes"][number]["data"]) {
    for (const i of r.ingredients) i.ingredientId = remap(i.ingredientId);
  }
  for (const { id, data } of b.recipes.sort(
    (a, b) => Number(!!b.data.isSide) - Number(!!a.data.isSide),
  )) {
    if (data.sideIds) data.sideIds = data.sideIds.map(remap);
    links(data);
    add("recipe", remap(id), data);
  }
  for (const { id, data } of b.plans) {
    for (const s of data.snapshots) {
      links(s);
      s.recipeId = remap(s.recipeId);
    }
    add("plan", remap(id), data);
  }
  for (const { id, data: r } of b.shopping) {
    r.planId = remap(r.planId);
    r.listId = await deriveId(listKey(r.planId, r.start, r.end));
    if (r.ingredientId) r.ingredientId = remap(r.ingredientId);
    if (r.ingredientId) ids.set(id, await deriveId(productKey(r)));
    add("shopping", remap(id), r);
  }
  let order = Math.max(
    0,
    ...(await db.visible())
      .filter((r) => r.entity === "pantry")
      .map((r) => Number(r.payload?.order)),
  );
  for (const { id, data } of (b.pantry ?? []).sort(
    (a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id),
  )) {
    data.order = ++order;
    data.restored = true;
    if (data.previousMinimum)
      data.previousMinimum = remap(data.previousMinimum);
    if (data.reversal) data.reversal = remap(data.reversal);
    if (data.meal) data.meal.planId = remap(data.meal.planId);
    for (const l of data.lines) {
      l.ingredientId = remap(l.ingredientId);
      if (l.purchase) l.purchase = remap(l.purchase);
    }
    add("pantry", remap(id), data);
  }
  requireOwner(db);
  return { rows, renamed, db };
}
export function commitImport(
  batch: Awaited<ReturnType<typeof preview>>,
  authorized: () => boolean,
) {
  const { db, rows } = batch;
  return db.transaction("rw", db.tables, async () => {
    requireOwner(db);
    const movements = rows.filter((r) => r.entity === "pantry");
    for (const { entity, id, data, archive } of rows) {
      if (entity === "pantry") continue;
      if (!authorized() || (await db.read(id))) throw new RangeError();
      await db.write({ ...db.create(entity), aggregateId: id }, "create", data);
      if (archive) await db.write((await db.edit(id)).context, "delete", null);
    }
    await db.restoreMovements(movements, authorized);
    if (!authorized()) throw new RangeError();
  });
}
