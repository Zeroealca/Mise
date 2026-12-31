import { movementSchema } from "./pantry.js";
import { shoppingSchema } from "./shopping.js";
import { planSchema } from "./plans.js";
import { ingredientSchema, recipeSchema } from "./recipes.js";
import { z } from "zod";

const uuid = z.uuid().toLowerCase();
const version = z.int().min(0).max(2147483647);
const entity = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
const body = z.record(z.string(), z.json());
export type Payload = z.infer<typeof body>;
export type Adapter = {
  schema: z.ZodType<Payload>;
  canWrite: (role: "OWNER" | "MEMBER") => boolean;
};
export type Registry = ReadonlyMap<string, Adapter>;
const canWrite: Adapter["canWrite"] = (role) =>
  role === "OWNER" || role === "MEMBER";
export const entities: Registry = new Map<string, Adapter>([
  ["ingredient", { schema: ingredientSchema, canWrite }],
  ["pantry", { schema: movementSchema, canWrite }],
  ["plan", { schema: planSchema, canWrite }],
  ["shopping", { schema: shoppingSchema, canWrite }],
  ["recipe", { schema: recipeSchema, canWrite }],
]);
export const operationSchema = z.strictObject({
  conversionId: uuid.exactOptional(),
  aliasVersions: z.record(uuid, version.positive()).exactOptional(),
  operationId: uuid,
  aggregateId: uuid,
  entity,
  format: z.literal(1),
  baseVersion: version,
  type: z.enum(["create", "update", "delete", "restore"]),
  payload: body.nullable(),
});
export type Operation = z.infer<typeof operationSchema>;
// Keep the envelope strict. Classify malformed entity data per receipt.
const wireOperation = operationSchema.extend({ payload: z.json() });
export type WireOperation = z.infer<typeof wireOperation>;
function safeJson(value: unknown): boolean {
  if (typeof value === "string")
    return !/[\uD800-\uDFFF]/u.test(value) && !value.includes("\0");
  if (typeof value === "object" && value)
    return Object.entries(value).every(([k, v]) => safeJson(k) && safeJson(v));
  return true;
}
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );
}
export function validatePayload(
  registry: Registry,
  key: string,
  value: Payload,
) {
  const result = registry.get(key)?.schema.safeParse(value);
  return (
    !!result?.success &&
    safeJson(value) &&
    canonical(result.data) === canonical(value)
  );
}
export function problem(registry: Registry, op: Operation) {
  if (op.entity === "pantry" && op.type !== "create") return "immutable";
  if (!registry.has(op.entity)) return "unsupported";
  if (
    (op.type === "create") !== (op.baseVersion === 0) ||
    op.baseVersion === 2147483647
  )
    return "invalid-version";
  if (
    op.type === "delete"
      ? op.payload !== null
      : !op.payload || !validatePayload(registry, op.entity, op.payload)
  )
    return "invalid-data";
  if (
    encodeURIComponent(JSON.stringify(op)).replace(/%../g, "x").length >
    (op.entity === "plan" ? 1000000 : op.entity === "pantry" ? 58000 : 16000)
  )
    return "too-large";
  return null;
}
export const recordSchema = z
  .strictObject({
    entity,
    aggregateId: uuid,
    version: version.positive(),
    updatedAt: z.iso.datetime(),
    deletedAt: z.iso.datetime().nullable(),
    payload: body.nullable(),
  })
  .refine((r) => (r.deletedAt === null) === (r.payload !== null));
export const resultSchema = z.strictObject({
  operationId: uuid,
  status: z.enum(["applied", "conflict", "rejected"]),
  record: recordSchema.nullable(),
  reason: z.string().max(100).optional(),
});
export const sharedScopeSchema = z.strictObject({
  workspaceId: uuid,
  membershipId: uuid,
});
export const sharedPushSchema = sharedScopeSchema
  .extend({
    operations: z.array(wireOperation).min(1).max(20),
  })
  .refine(
    (v) =>
      new Set(v.operations.map((o) => o.aggregateId)).size ===
        v.operations.length &&
      new Set(v.operations.map((o) => o.operationId)).size ===
        v.operations.length,
  );
export const resultsSchema = z.array(resultSchema).min(1).max(20);
const cursor = z.string().min(1).max(128);
export const sharedPullSchema = sharedScopeSchema.extend({
  cursor,
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const pageSchema = z.strictObject({
  records: z.array(recordSchema),
  nextCursor: cursor,
  hasMore: z.boolean(),
});
export type SyncRecord = z.infer<typeof recordSchema>;
export type SyncResult = z.infer<typeof resultSchema>;
export type SyncPage = z.infer<typeof pageSchema>;
export const eventSchema = z.strictObject({ entity, value: body.nullable() });
export const makeSyncDocs = (): Record<"push" | "page" | "results", object> => {
  const options = {
    target: "openapi-3.0" as const,
    unrepresentable: "any" as const,
  };
  return {
    push: z.toJSONSchema(
      z.object({
        workspaceId: uuid,
        membershipId: uuid,
        operations: z
          .array(
            z.union([
              operationSchema.extend({
                entity: z.literal("pantry"),
                payload: movementSchema,
              }),
              operationSchema.extend({
                entity: z.literal("shopping"),
                payload: shoppingSchema.nullable(),
              }),
              operationSchema.extend({
                entity: z.literal("plan"),
                payload: planSchema.nullable(),
              }),
              operationSchema.extend({
                entity: z.literal("recipe"),
                payload: recipeSchema.nullable(),
              }),
              operationSchema.extend({
                entity: z.literal("ingredient"),
                payload: ingredientSchema.nullable(),
              }),
            ]),
          )
          .min(1)
          .max(20),
      }),
      { ...options, io: "input" },
    ),
    results: z.toJSONSchema(resultsSchema, options),
    page: z.toJSONSchema(pageSchema, options),
  };
};
