import { z } from "zod";
import { ApiError, type FieldIssue } from "../api-error.js";

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const loginSchema = z.object({
  email,
  password: z.string().min(1),
});

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email,
  password: z.string(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;

// Field issues never echo the submitted value: only a path and an upper-snake code.
function toFieldIssues(error: z.ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    code: issue.code.toUpperCase(),
  }));
}

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw ApiError.validation(toFieldIssues(result.error));
  }
  return result.data;
}
