import { z } from "zod";
import { isStorableText } from "../text.js";

// `parseBody` and the field issue codes moved to `src/validation.ts` so other modules can use
// them without importing from `auth/`. They are re-exported here, unchanged.
export { FIELD_ISSUE_CODES, parseBody } from "../validation.js";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const loginSchema = z.object({
  email,
  password: z.string().min(1),
});

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(100).refine(isStorableText),
  email,
  password: z.string(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
