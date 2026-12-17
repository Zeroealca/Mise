import { z } from "zod";
export const noteSchema = z.strictObject({ text: z.string().min(1).max(512) });
