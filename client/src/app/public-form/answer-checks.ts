import type { FieldType } from "../forms/form-types";

// Client mirror of the server's answer validation (plan P4). The server is the authority; this
// copy gives inline messages before anything is sent. Lengths match server/src/limits.ts.

export const SHORT_TEXT_MAX = 500;
export const LONG_TEXT_MAX = 5000;
export const EMAIL_MAX = 254;

export interface PublicField {
  id: string;
  type: FieldType;
  label: string;
  placeholder: string | null;
  required: boolean;
  options: string[] | null;
}

/** What the respondent has entered so far: raw input, not yet validated. */
export type DraftValue = string | string[] | number | null;
export type Drafts = Readonly<Record<string, DraftValue | undefined>>;

export type AnswerValue = string | number | string[];

export interface AnswerCheck {
  /** The body to send: only answered fields have a key. */
  answers: Record<string, AnswerValue>;
  /** A message per field id, for fields that cannot be sent as they are. */
  errors: Record<string, string>;
}

export const ANSWER_MESSAGES = {
  required: "This field is required.",
  email: "Enter a valid email address.",
  number: "Enter a number.",
  unsafeInteger: "This whole number is too large. Enter a smaller whole number.",
  choice: "Choose one of the options.",
  rating: "Choose a rating from 1 to 5.",
} as const;

function tooLong(max: number): string {
  return `Use at most ${max} characters.`;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

type Outcome = { answer: AnswerValue } | { empty: true } | { error: string };

function checkText(draft: DraftValue | undefined, max: number): Outcome {
  if (typeof draft !== "string" || draft.trim() === "") {
    return { empty: true };
  }
  return draft.length > max ? { error: tooLong(max) } : { answer: draft };
}

function checkEmail(draft: DraftValue | undefined): Outcome {
  if (typeof draft !== "string" || draft.trim() === "") {
    return { empty: true };
  }
  const trimmed = draft.trim();
  if (trimmed.length > EMAIL_MAX) {
    return { error: tooLong(EMAIL_MAX) };
  }
  return EMAIL_PATTERN.test(trimmed) ? { answer: trimmed } : { error: ANSWER_MESSAGES.email };
}

/**
 * Mirrors the server: finite, and a whole number must be a safe integer so the stored value is the one typed.
 * Text that is not a finite number gets the "Enter a number." message; a whole number that is too large gets its own.
 */
function judgeNumber(value: number): Outcome {
  if (!Number.isFinite(value)) {
    return { error: ANSWER_MESSAGES.number };
  }
  return Number.isInteger(value) && !Number.isSafeInteger(value) ? { error: ANSWER_MESSAGES.unsafeInteger } : { answer: value };
}

function checkNumber(draft: DraftValue | undefined): Outcome {
  if (typeof draft === "number") {
    return judgeNumber(draft);
  }
  if (typeof draft !== "string" || draft.trim() === "") {
    return { empty: true };
  }
  return judgeNumber(Number(draft.trim()));
}

function checkOne(draft: DraftValue | undefined, options: readonly string[]): Outcome {
  if (typeof draft !== "string" || draft === "") {
    return { empty: true };
  }
  return options.includes(draft) ? { answer: draft } : { error: ANSWER_MESSAGES.choice };
}

function checkMany(draft: DraftValue | undefined, options: readonly string[]): Outcome {
  if (!Array.isArray(draft) || draft.length === 0) {
    return { empty: true };
  }
  const unique = [...new Set(draft)];
  return unique.every((item) => options.includes(item)) ? { answer: unique } : { error: ANSWER_MESSAGES.choice };
}

function checkRating(draft: DraftValue | undefined): Outcome {
  if (typeof draft !== "number") {
    return { empty: true };
  }
  return Number.isInteger(draft) && draft >= 1 && draft <= 5 ? { answer: draft } : { error: ANSWER_MESSAGES.rating };
}

function checkField(field: PublicField, draft: DraftValue | undefined): Outcome {
  const options = field.options ?? [];
  switch (field.type) {
    case "SHORT_TEXT":
      return checkText(draft, SHORT_TEXT_MAX);
    case "LONG_TEXT":
      return checkText(draft, LONG_TEXT_MAX);
    case "EMAIL":
      return checkEmail(draft);
    case "NUMBER":
      return checkNumber(draft);
    case "MULTIPLE_CHOICE":
    case "DROPDOWN":
      return checkOne(draft, options);
    case "CHECKBOXES":
      return checkMany(draft, options);
    case "RATING":
      return checkRating(draft);
    case "HEADING":
      return { empty: true };
    default: {
      const unreachable: never = field.type;
      return unreachable;
    }
  }
}

/** Turns the drafts into the request body, or into one message per field that is not acceptable. */
export function checkAnswers(fields: readonly PublicField[], drafts: Drafts): AnswerCheck {
  const answers: Record<string, AnswerValue> = {};
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (field.type === "HEADING") {
      continue;
    }
    const outcome = checkField(field, drafts[field.id]);
    if ("answer" in outcome) {
      answers[field.id] = outcome.answer;
    } else if ("error" in outcome) {
      errors[field.id] = outcome.error;
    } else if (field.required) {
      errors[field.id] = ANSWER_MESSAGES.required;
    }
  }
  return { answers, errors };
}
