// The nine field types in one place (docs/ai/M2-M3-plan.md section 3). Schemas, answer validation
// and columns read what each type allows from here. No Express and no Prisma imports.

export const FIELD_TYPES = [
  "SHORT_TEXT",
  "LONG_TEXT",
  "EMAIL",
  "NUMBER",
  "MULTIPLE_CHOICE",
  "CHECKBOXES",
  "DROPDOWN",
  "RATING",
  "HEADING",
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

export interface FieldTypeRules {
  /** The field carries a list of options. */
  readonly choice: boolean;
  /** The field may carry a placeholder. */
  readonly placeholder: boolean;
  /** Respondents answer it (a heading has no answer). */
  readonly answer: boolean;
}

const RULES: Readonly<Record<FieldType, FieldTypeRules>> = {
  SHORT_TEXT: { choice: false, placeholder: true, answer: true },
  LONG_TEXT: { choice: false, placeholder: true, answer: true },
  EMAIL: { choice: false, placeholder: true, answer: true },
  NUMBER: { choice: false, placeholder: true, answer: true },
  MULTIPLE_CHOICE: { choice: true, placeholder: false, answer: true },
  CHECKBOXES: { choice: true, placeholder: false, answer: true },
  DROPDOWN: { choice: true, placeholder: false, answer: true },
  RATING: { choice: false, placeholder: false, answer: true },
  HEADING: { choice: false, placeholder: false, answer: false },
};

export function fieldTypeRules(type: FieldType): FieldTypeRules {
  return RULES[type];
}
