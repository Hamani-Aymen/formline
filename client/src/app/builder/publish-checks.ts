import { isChoiceType, isAnswerable, type FieldType } from "../forms/form-types";
import type { EditorField } from "./editor-state";

// Client mirror of the server's publish checks (plan P7). The server is the authority and runs
// the same checks on every save of a published form; this copy lets the builder explain a
// problem before it sends anything. The size constants match server/src/forms/publish-checks.ts.

export const PUBLIC_BODY_LIMIT_BYTES = 2 * 1024 * 1024;
const WORST_BYTES_PER_CHARACTER = 6;
const KEY_OVERHEAD = 36 + 2 + 1 + 1;
const ENVELOPE_OVERHEAD = 64;
const NUMBER_BYTES = 32;
const SHORT_TEXT_MAX = 500;
const LONG_TEXT_MAX = 5000;
const EMAIL_MAX = 254;

export type ProblemCode =
  | "FORM_EMPTY"
  | "LABEL_REQUIRED"
  | "OPTIONS_REQUIRED"
  | "OPTION_BLANK"
  | "OPTION_DUPLICATE"
  | "FORM_TOO_LARGE";

export interface PublishProblem {
  code: ProblemCode;
  /** Zero-based index in the field list, or `null` for a problem with the whole form. */
  fieldIndex: number | null;
}

function stringBytes(characters: number): number {
  return characters * WORST_BYTES_PER_CHARACTER + 2;
}

function answerBytes(type: FieldType, options: readonly string[]): number {
  switch (type) {
    case "SHORT_TEXT":
      return stringBytes(SHORT_TEXT_MAX);
    case "LONG_TEXT":
      return stringBytes(LONG_TEXT_MAX);
    case "EMAIL":
      return stringBytes(EMAIL_MAX);
    case "NUMBER":
      return NUMBER_BYTES;
    case "RATING":
      return 1;
    case "MULTIPLE_CHOICE":
    case "DROPDOWN":
      return stringBytes(options.reduce((max, option) => Math.max(max, option.length), 0));
    case "CHECKBOXES":
      return options.reduce((sum, option) => sum + stringBytes(option.length) + 1, 2);
    case "HEADING":
      return 0;
    default: {
      const unreachable: never = type;
      return unreachable;
    }
  }
}

export function estimateMaxSubmissionBytes(fields: readonly Pick<EditorField, "type" | "options">[]): number {
  let total = ENVELOPE_OVERHEAD;
  for (const field of fields) {
    if (isAnswerable(field.type)) {
      total += KEY_OVERHEAD + answerBytes(field.type, field.options);
    }
  }
  return total;
}

export function publishProblems(fields: readonly EditorField[]): PublishProblem[] {
  const problems: PublishProblem[] = [];
  if (fields.length === 0) {
    problems.push({ code: "FORM_EMPTY", fieldIndex: null });
  }
  fields.forEach((field, fieldIndex) => {
    if (field.label.trim() === "") {
      problems.push({ code: "LABEL_REQUIRED", fieldIndex });
    }
    if (!isChoiceType(field.type)) {
      return;
    }
    if (field.options.length === 0) {
      problems.push({ code: "OPTIONS_REQUIRED", fieldIndex });
      return;
    }
    const seen = new Set<string>();
    for (const option of field.options) {
      if (option.trim() === "") {
        problems.push({ code: "OPTION_BLANK", fieldIndex });
      } else if (seen.has(option)) {
        problems.push({ code: "OPTION_DUPLICATE", fieldIndex });
      }
      seen.add(option);
    }
  });
  if (estimateMaxSubmissionBytes(fields) > PUBLIC_BODY_LIMIT_BYTES) {
    problems.push({ code: "FORM_TOO_LARGE", fieldIndex: null });
  }
  return problems;
}

export function describeProblem(problem: PublishProblem): string {
  const where = problem.fieldIndex === null ? "" : `Block ${problem.fieldIndex + 1}: `;
  switch (problem.code) {
    case "FORM_EMPTY":
      return "Add at least one block.";
    case "LABEL_REQUIRED":
      return `${where}add a label.`;
    case "OPTIONS_REQUIRED":
      return `${where}add at least one option.`;
    case "OPTION_BLANK":
      return `${where}an option is empty.`;
    case "OPTION_DUPLICATE":
      return `${where}an option is repeated.`;
    case "FORM_TOO_LARGE":
      return "This form is too large to accept responses. Remove some blocks or options.";
    default: {
      const unreachable: never = problem.code;
      return unreachable;
    }
  }
}

const FIELD_PATH = /^fields\.(\d+)(?:\.([a-zA-Z]+))?(?:\.\d+)?$/u;

/** Explains one issue from a `400 VALIDATION_FAILED` answer to a save, in the same words as the local checks. */
export function describeServerIssue(issue: { path: string; code: string }): string {
  if (issue.code === "FORM_EMPTY") {
    return describeProblem({ code: "FORM_EMPTY", fieldIndex: null });
  }
  if (issue.code === "FORM_TOO_LARGE") {
    return describeProblem({ code: "FORM_TOO_LARGE", fieldIndex: null });
  }
  const match = FIELD_PATH.exec(issue.path);
  const index = match?.[1];
  if (match === null || index === undefined) {
    return "This form could not be saved. Check the title, the description and the blocks.";
  }
  const fieldIndex = Number(index);
  const part = match[2];
  if (part === "label" && issue.code === "FIELD_REQUIRED") {
    return describeProblem({ code: "LABEL_REQUIRED", fieldIndex });
  }
  if (part === "options" && issue.code === "FIELD_DUPLICATE") {
    return describeProblem({ code: "OPTION_DUPLICATE", fieldIndex });
  }
  if (part === "options" && issue.code === "FIELD_REQUIRED") {
    return describeProblem({ code: issue.path.split(".").length > 3 ? "OPTION_BLANK" : "OPTIONS_REQUIRED", fieldIndex });
  }
  return `Block ${fieldIndex + 1}: check the ${part ?? "block"}.`;
}
