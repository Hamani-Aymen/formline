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

// Field issue codes are Formline's own (upper-snake). Zod's internal issue names never reach the
// API, so a library upgrade cannot change the contract. Field issues never echo submitted values.
export const FIELD_ISSUE_CODES = ["FIELD_INVALID", "FIELD_TOO_SHORT", "FIELD_TOO_LONG"] as const;

function fieldIssueCode(issue: z.ZodError["issues"][number]): (typeof FIELD_ISSUE_CODES)[number] {
  if (issue.code === "too_small") {
    return "FIELD_TOO_SHORT";
  }
  if (issue.code === "too_big") {
    return "FIELD_TOO_LONG";
  }
  return "FIELD_INVALID";
}

function toFieldIssues(error: z.ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    code: fieldIssueCode(issue),
  }));
}

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw ApiError.validation(toFieldIssues(result.error));
  }
  return result.data;
}
