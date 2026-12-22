import { ANSWER_LIMITS, PUBLIC_BODY_LIMIT_BYTES } from "../limits.js";
import { fieldTypeRules, type FieldType } from "../field-types.js";
import type { FieldInput, Issue } from "./types.js";

// Pure checks that apply to every `PUT` whose resulting status is PUBLISHED (plan P7), plus the
// size budget of plan P2. No Express and no Prisma imports.

/** JSON can write one character as up to six bytes (`\u00XX`). */
const WORST_BYTES_PER_CHARACTER = 6;
/** `"<36-character id>":` and the comma that follows. */
const KEY_OVERHEAD = 36 + 2 + 1 + 1;
/** `{"answers":{}}` plus slack. */
const ENVELOPE_OVERHEAD = 64;
/** The longest JSON text of a finite number, for example `-1.7976931348623157e+308`. */
const NUMBER_BYTES = 32;

function stringBytes(characters: number): number {
  return characters * WORST_BYTES_PER_CHARACTER + 2;
}

function longest(options: readonly string[]): number {
  return options.reduce((max, option) => Math.max(max, option.length), 0);
}

function answerBytes(type: FieldType, options: readonly string[]): number {
  switch (type) {
    case "SHORT_TEXT":
      return stringBytes(ANSWER_LIMITS.shortText);
    case "LONG_TEXT":
      return stringBytes(ANSWER_LIMITS.longText);
    case "EMAIL":
      return stringBytes(ANSWER_LIMITS.email);
    case "NUMBER":
      return NUMBER_BYTES;
    case "RATING":
      return 1;
    case "MULTIPLE_CHOICE":
    case "DROPDOWN":
      return stringBytes(longest(options));
    case "CHECKBOXES":
      // The array holds each option at most once: brackets, quotes, commas and the characters.
      return options.reduce((sum, option) => sum + stringBytes(option.length) + 1, 2);
    case "HEADING":
      return 0;
    default: {
      const unreachable: never = type;
      return unreachable;
    }
  }
}

/** A conservative upper bound, in bytes, of the largest valid submission body for these fields. */
export function estimateMaxSubmissionBytes(fields: readonly Pick<FieldInput, "type" | "options">[]): number {
  let total = ENVELOPE_OVERHEAD;
  for (const field of fields) {
    if (!fieldTypeRules(field.type).answer) {
      continue;
    }
    total += KEY_OVERHEAD + answerBytes(field.type, field.options ?? []);
  }
  return total;
}

export function publishIssues(fields: readonly FieldInput[]): Issue[] {
  const issues: Issue[] = [];
  if (fields.length === 0) {
    issues.push({ path: "fields", code: "FORM_EMPTY" });
  }
  fields.forEach((field, index) => {
    if (field.label.trim() === "") {
      issues.push({ path: `fields.${index}.label`, code: "FIELD_REQUIRED" });
    }
    if (!fieldTypeRules(field.type).choice) {
      return;
    }
    const options = field.options ?? [];
    if (options.length === 0) {
      issues.push({ path: `fields.${index}.options`, code: "FIELD_REQUIRED" });
      return;
    }
    const seen = new Set<string>();
    options.forEach((option, optionIndex) => {
      if (option.trim() === "") {
        issues.push({ path: `fields.${index}.options.${optionIndex}`, code: "FIELD_REQUIRED" });
      } else if (seen.has(option)) {
        issues.push({ path: `fields.${index}.options.${optionIndex}`, code: "FIELD_DUPLICATE" });
      }
      seen.add(option);
    });
  });
  if (estimateMaxSubmissionBytes(fields) > PUBLIC_BODY_LIMIT_BYTES) {
    issues.push({ path: "fields", code: "FORM_TOO_LARGE" });
  }
  return issues;
}

/** Duplicate field ids in one payload are rejected (SPEC section 4). */
export function duplicateIdIssues(fields: readonly FieldInput[]): Issue[] {
  const seen = new Set<string>();
  const issues: Issue[] = [];
  fields.forEach((field, index) => {
    if (field.id === undefined) {
      return;
    }
    if (seen.has(field.id)) {
      issues.push({ path: `fields.${index}.id`, code: "FIELD_DUPLICATE" });
    }
    seen.add(field.id);
  });
  return issues;
}
