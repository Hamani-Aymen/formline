import { FIELD_TYPES, type FieldType } from "./field-types.js";

// The field definition stored with every submission (SPEC: `fieldsSnapshot`). Pure, no Prisma.
// It is a `type` alias, not an interface, so it is assignable to a JSON value.

export type SnapshotField = {
  id: string;
  type: FieldType;
  label: string;
  placeholder: string | null;
  required: boolean;
  options: string[] | null;
  order: number;
};

export type AnswerValue = string | number | string[];

export function toSnapshot(
  fields: readonly { id: string; type: FieldType; label: string; placeholder: string | null; required: boolean; options: string[] | null }[],
): SnapshotField[] {
  return fields.map((field, order) => ({
    id: field.id,
    type: field.type,
    label: field.label,
    placeholder: field.placeholder,
    required: field.required,
    options: field.options,
    order,
  }));
}

function isFieldType(value: unknown): value is FieldType {
  return typeof value === "string" && FIELD_TYPES.some((type) => type === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStringArray(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : null;
}

/** Reads stored JSON defensively: an entry that is not a well-formed field is dropped. */
export function parseSnapshot(value: unknown): SnapshotField[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const fields: SnapshotField[] = [];
  value.forEach((entry: unknown, index) => {
    if (!isRecord(entry)) {
      return;
    }
    const { id, type, label, placeholder, required, options, order } = entry;
    if (typeof id !== "string" || !isFieldType(type) || typeof label !== "string") {
      return;
    }
    fields.push({
      id,
      type,
      label,
      placeholder: typeof placeholder === "string" ? placeholder : null,
      required: required === true,
      options: readStringArray(options),
      order: typeof order === "number" ? order : index,
    });
  });
  return fields;
}

/** Reads stored answers: only strings, finite numbers and string arrays are answers. */
export function parseAnswers(value: unknown): Record<string, AnswerValue> {
  const answers: Record<string, AnswerValue> = {};
  if (!isRecord(value)) {
    return answers;
  }
  for (const [key, answer] of Object.entries(value)) {
    if (typeof answer === "string" || (typeof answer === "number" && Number.isFinite(answer))) {
      answers[key] = answer;
    } else if (Array.isArray(answer)) {
      answers[key] = answer.filter((item): item is string => typeof item === "string");
    }
  }
  return answers;
}
