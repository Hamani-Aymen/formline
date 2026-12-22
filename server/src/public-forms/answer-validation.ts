import { z } from "zod";
import type { AnswerValue } from "../field-snapshot.js";
import type { FieldType } from "../field-types.js";
import { ANSWER_LIMITS } from "../limits.js";
import { isStorableText } from "../text.js";

// Pure answer validation (plan P4). No Express and no Prisma imports. Issues never echo a value.

export interface AnswerField {
  id: string;
  type: FieldType;
  required: boolean;
  options: string[] | null;
}

export interface AnswerIssue {
  path: string;
  code: "FIELD_REQUIRED" | "FIELD_INVALID" | "FIELD_TOO_LONG" | "FIELD_UNKNOWN";
}

export type AnswerValidation =
  | { ok: true; answers: Record<string, AnswerValue> }
  | { ok: false; issues: AnswerIssue[] };

type FieldOutcome =
  | { kind: "answered"; value: AnswerValue }
  | { kind: "unanswered" }
  | { kind: "invalid"; code: "FIELD_INVALID" | "FIELD_TOO_LONG" };

const ANSWERED = (value: AnswerValue): FieldOutcome => ({ kind: "answered", value });
const UNANSWERED: FieldOutcome = { kind: "unanswered" };
const INVALID: FieldOutcome = { kind: "invalid", code: "FIELD_INVALID" };
const TOO_LONG: FieldOutcome = { kind: "invalid", code: "FIELD_TOO_LONG" };

const emailSchema = z.email();

function text(value: unknown, max: number): FieldOutcome {
  if (typeof value !== "string" || !isStorableText(value)) {
    return INVALID;
  }
  if (value.trim() === "") {
    return UNANSWERED;
  }
  return value.length > max ? TOO_LONG : ANSWERED(value);
}

function email(value: unknown): FieldOutcome {
  if (typeof value !== "string") {
    return INVALID;
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    return UNANSWERED;
  }
  if (trimmed.length > ANSWER_LIMITS.email) {
    return TOO_LONG;
  }
  return emailSchema.safeParse(trimmed).success ? ANSWERED(trimmed) : INVALID;
}

/** A finite number; a whole number must also be exactly representable (`Number.isSafeInteger`), so a stored value is the one the user typed. */
function isStorableNumber(value: number): boolean {
  return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
}

function number(value: unknown): FieldOutcome {
  if (typeof value === "string" && value.trim() === "") {
    return UNANSWERED;
  }
  return typeof value === "number" && isStorableNumber(value) ? ANSWERED(value) : INVALID;
}

function oneOf(value: unknown, options: readonly string[]): FieldOutcome {
  if (typeof value !== "string") {
    return INVALID;
  }
  if (value.trim() === "") {
    return UNANSWERED;
  }
  return options.includes(value) ? ANSWERED(value) : INVALID;
}

function manyOf(value: unknown, options: readonly string[]): FieldOutcome {
  if (!Array.isArray(value)) {
    return INVALID;
  }
  if (value.length === 0) {
    return UNANSWERED;
  }
  const picked: string[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== "string" || !options.includes(item) || picked.includes(item)) {
      return INVALID;
    }
    picked.push(item);
  }
  return ANSWERED(picked);
}

function rating(value: unknown): FieldOutcome {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= ANSWER_LIMITS.ratingMin &&
    value <= ANSWER_LIMITS.ratingMax
    ? ANSWERED(value)
    : INVALID;
}

function check(field: AnswerField, value: unknown): FieldOutcome {
  const options = field.options ?? [];
  switch (field.type) {
    case "SHORT_TEXT":
      return text(value, ANSWER_LIMITS.shortText);
    case "LONG_TEXT":
      return text(value, ANSWER_LIMITS.longText);
    case "EMAIL":
      return email(value);
    case "NUMBER":
      return number(value);
    case "MULTIPLE_CHOICE":
    case "DROPDOWN":
      return oneOf(value, options);
    case "CHECKBOXES":
      return manyOf(value, options);
    case "RATING":
      return rating(value);
    case "HEADING":
      // A heading takes no answer: any value, even an empty one, is rejected.
      return INVALID;
    default: {
      const unreachable: never = field.type;
      return unreachable;
    }
  }
}

/**
 * Validates the `answers` object against the form's fields. An unanswered optional field has no
 * key in the result. `null` is never an answer. A key that is not a field of the form is one
 * `FIELD_UNKNOWN` issue at path `answers` (the key is not echoed).
 */
export function validateAnswers(fields: readonly AnswerField[], raw: Readonly<Record<string, unknown>>): AnswerValidation {
  const issues: AnswerIssue[] = [];
  const answers: Record<string, AnswerValue> = {};
  const known = new Set(fields.map((field) => field.id));

  if (Object.keys(raw).some((key) => !known.has(key))) {
    issues.push({ path: "answers", code: "FIELD_UNKNOWN" });
  }

  for (const field of fields) {
    const path = `answers.${field.id}`;
    const present = Object.hasOwn(raw, field.id);
    if (!present) {
      if (field.required && field.type !== "HEADING") {
        issues.push({ path, code: "FIELD_REQUIRED" });
      }
      continue;
    }
    const outcome = check(field, raw[field.id]);
    switch (outcome.kind) {
      case "answered":
        answers[field.id] = outcome.value;
        break;
      case "unanswered":
        if (field.required) {
          issues.push({ path, code: "FIELD_REQUIRED" });
        }
        break;
      case "invalid":
        issues.push({ path, code: outcome.code });
        break;
      default: {
        const unreachable: never = outcome;
        return unreachable;
      }
    }
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, answers };
}
