// Shapes of the forms API (docs/ai/M2-M3-plan.md). Dates arrive as ISO strings.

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
export type FormStatus = "DRAFT" | "PUBLISHED";

export interface FormField {
  id: string;
  type: FieldType;
  label: string;
  placeholder: string | null;
  required: boolean;
  options: string[] | null;
  order: number;
}

export interface Form {
  id: string;
  title: string;
  description: string | null;
  status: FormStatus;
  thankYouMessage: string;
  slug: string;
  isCanonical: boolean;
  createdAt: string;
  updatedAt: string;
  fields: FormField[];
}

export interface FormSummary {
  id: string;
  title: string;
  description: string | null;
  status: FormStatus;
  slug: string;
  isCanonical: boolean;
  responseCount: number;
  createdAt: string;
  updatedAt: string;
}

export function isChoiceType(type: FieldType): boolean {
  return type === "MULTIPLE_CHOICE" || type === "CHECKBOXES" || type === "DROPDOWN";
}

export function allowsPlaceholder(type: FieldType): boolean {
  return type === "SHORT_TEXT" || type === "LONG_TEXT" || type === "EMAIL" || type === "NUMBER";
}

export function isAnswerable(type: FieldType): boolean {
  return type !== "HEADING";
}

/** Shown after a draft's link is copied: the link exists but nobody can fill the form yet. */
export const DRAFT_LINK_NOTE = "This form is a draft. Its public link will work after you publish it.";

/** The public URL of a form. Same origin as the app. */
export function publicFormPath(slug: string): string {
  return `/f/${slug}`;
}
