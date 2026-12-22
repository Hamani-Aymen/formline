import { z } from "zod";

// `answers` maps a field id to its value. Each value is checked against the field's definition
// by `validateAnswers`, which needs the form; here only the envelope is validated.
//
// The object is passed on as parsed, not rebuilt: `z.record` copies the keys it knows and would
// drop a raw `__proto__` key, so an unknown key could pass unseen instead of being refused.
const answersSchema = z.custom<Record<string, unknown>>((value) => typeof value === "object" && value !== null && !Array.isArray(value));

export const submissionSchema = z.strictObject({
  answers: answersSchema,
});

export type SubmissionInput = z.infer<typeof submissionSchema>;
