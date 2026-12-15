import type { HealthResponse } from "@mise/types";
import { z } from "zod";

export const healthResponseSchema = z.strictObject({
  status: z.literal("ok"),
}) satisfies z.ZodType<HealthResponse>;
