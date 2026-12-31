import type { HealthResponse, Identity, Workspace } from "@mise/types";
import { z } from "zod";

export const healthResponseSchema = z.strictObject({
  status: z.literal("ok"),
}) satisfies z.ZodType<HealthResponse>;

export const userNameSchema = z
  .string()
  .trim()
  .min(1, "Escribe tu nombre")
  .max(100, "Usa hasta 100 caracteres");
export const loginSchema = z.object({
  email: z.string().trim().pipe(z.email("Escribe un correo válido")),
  password: z
    .string()
    .min(8, "Usa al menos 8 caracteres")
    .max(128, "Usa hasta 128 caracteres"),
});

export const identitySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
}) satisfies z.ZodType<Identity>;
export const workspaceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(["OWNER", "MEMBER"]),
}) satisfies z.ZodType<Workspace>;
export const authFormSchema = (signup: boolean) =>
  loginSchema
    .extend({ name: z.string().optional() })
    .superRefine((data, ctx) => {
      if (signup && !userNameSchema.safeParse(data.name).success)
        ctx.addIssue({
          code: "custom",
          path: ["name"],
          message: "Escribe tu nombre (hasta 100 caracteres)",
        });
    });
export * from "./sync.js";
export const accessSchema = z.object({
  user: identitySchema,
  workspace: workspaceSchema,
  expiresAt: z.iso.datetime(),
  protocol: z.number().int().optional(),
  context: z.string().min(1).optional(),
});
export type Access = z.infer<typeof sharedAccessSchema>;
export * from "./recipes.js";
export * from "./plans.js";
export * from "./shopping.js";
export * from "./backup.js";
export * from "./pantry.js";

export const sharedProtocol = 3;
export const sharedAccessSchema = accessSchema
  .extend({
    workspace: workspaceSchema
      .extend({
        membershipId: z.uuid(),
        hasOtherMembers: z.boolean(),
        sharingMode: z.enum(["closed", "restricted", "active"]).optional(),
      })
      .strict(),
    grantExpiresAt: z.iso.datetime(),
    protocol: z.literal(sharedProtocol),
    context: z.string().min(1),
  })
  .strict();
