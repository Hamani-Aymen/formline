import { z } from "zod";

// `answers` maps a field id to its value. Each value is checked against the field's definition
// by `validateAnswers`, which needs the form; here only the envelope is validated.
export const submissionSchema = z.strictObject({
  answers: z.record(z.string(), z.unknown()),
});

export type SubmissionInput = z.infer<typeof submissionSchema>;
