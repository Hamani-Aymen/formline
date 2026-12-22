import { toSnapshot } from "../field-snapshot.js";
import { validateAnswers, type AnswerIssue } from "./answer-validation.js";
import type { PublicFormsRepository } from "./public-forms.repository.js";
import type { PublicForm } from "./types.js";

// Public use cases. Rules only: no HTTP types, no `ApiError`, no Prisma.

export type GetPublicFormResult = { kind: "found"; form: PublicForm } | { kind: "not-found" };
export type SubmitResult =
  | { kind: "created"; thankYouMessage: string }
  | { kind: "invalid"; issues: AnswerIssue[] }
  | { kind: "not-found" };

export interface PublicFormsService {
  get(slug: string): Promise<GetPublicFormResult>;
  submit(slug: string, answers: Readonly<Record<string, unknown>>): Promise<SubmitResult>;
}

export function createPublicFormsService(repository: PublicFormsRepository): PublicFormsService {
  return {
    async get(slug) {
      const form = await repository.findPublished(slug);
      return form === null ? { kind: "not-found" } : { kind: "found", form };
    },

    async submit(slug, answers) {
      const outcome = await repository.submit<SubmitResult>(slug, async (target) => {
        const checked = validateAnswers(target.fields, answers);
        if (!checked.ok) {
          return { result: { kind: "invalid", issues: checked.issues }, write: null };
        }
        return {
          result: { kind: "created", thankYouMessage: target.thankYouMessage },
          // Snapshot and answers come from the same in-memory definition the answers were checked against.
          write: { answers: checked.answers, fieldsSnapshot: toSnapshot(target.fields) },
        };
      });
      return outcome.kind === "not-found" ? { kind: "not-found" } : outcome.value;
    },
  };
}
