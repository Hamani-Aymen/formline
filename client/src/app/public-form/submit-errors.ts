import type { ApiFailure } from "../auth/api-types";
import { GENERIC_MESSAGE } from "../auth/error-messages";
import { ANSWER_MESSAGES } from "./answer-checks";

export interface SubmitProblem {
  /** The form is gone (unpublished or deleted) since the page loaded. */
  unavailable: boolean;
  /** A message for the whole form, or `null` when the field messages say it all. */
  form: string | null;
  /** A message per field id. */
  fields: Record<string, string>;
}

const ANSWERS_PREFIX = "answers.";

function fieldMessage(code: string): string {
  switch (code) {
    case "FIELD_REQUIRED":
      return ANSWER_MESSAGES.required;
    case "FIELD_TOO_LONG":
      return "This answer is too long.";
    default:
      return "This answer is not valid.";
  }
}

/** Turns a failed submission into what the page shows. */
export function describeSubmitFailure(failure: ApiFailure): SubmitProblem {
  switch (failure.code) {
    case "NOT_FOUND":
      return { unavailable: true, form: null, fields: {} };
    case "RATE_LIMITED":
      return { unavailable: false, form: "Too many submissions. Try again in a minute.", fields: {} };
    case "PAYLOAD_TOO_LARGE":
      return { unavailable: false, form: "Your answers are too large to send.", fields: {} };
    case "NETWORK":
      return { unavailable: false, form: "Cannot reach the server. Check your connection and try again.", fields: {} };
    case "VALIDATION_FAILED": {
      const fields: Record<string, string> = {};
      let form: string | null = null;
      for (const issue of failure.fields) {
        if (issue.path.startsWith(ANSWERS_PREFIX)) {
          fields[issue.path.slice(ANSWERS_PREFIX.length)] = fieldMessage(issue.code);
        } else {
          // The only issue without a field is an answer to a field the form no longer has.
          form = "This form was changed after you opened it. Reload the page and try again.";
        }
      }
      return { unavailable: false, form: form ?? (Object.keys(fields).length === 0 ? GENERIC_MESSAGE : null), fields };
    }
    default:
      return { unavailable: false, form: GENERIC_MESSAGE, fields: {} };
  }
}
