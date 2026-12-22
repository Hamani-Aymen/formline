import type { FieldType } from "../field-types.js";

// Plain types shared by the forms routes, service and repository. No Express and no Prisma.

export type FormStatus = "DRAFT" | "PUBLISHED";

/** Same shape as the API's field issue; declared here so the service need not import `api-error`. */
export interface Issue {
  path: string;
  code: string;
}

export interface FieldRecord {
  id: string;
  type: FieldType;
  label: string;
  placeholder: string | null;
  required: boolean;
  options: string[] | null;
  order: number;
}

export interface FormRecord {
  id: string;
  title: string;
  description: string | null;
  status: FormStatus;
  thankYouMessage: string;
  createdAt: Date;
  updatedAt: Date;
  slug: string;
  isCanonical: boolean;
  fields: FieldRecord[];
}

export interface FormSummary {
  id: string;
  title: string;
  description: string | null;
  status: FormStatus;
  slug: string;
  isCanonical: boolean;
  responseCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/** A field as sent by the client. A new field has no `id`. `order` is the array index. */
export interface FieldInput {
  id?: string;
  type: FieldType;
  label: string;
  placeholder: string | null;
  required: boolean;
  options: string[] | null;
}

export interface FormUpdateInput {
  title: string;
  description: string | null;
  thankYouMessage: string;
  status: FormStatus;
  /** The `updatedAt` the client last received (plan P12). */
  updatedAt: Date;
  fields: FieldInput[];
}

/** What the repository writes on `PUT`: the validated input with the new revision. */
export interface FormReplacement extends Omit<FormUpdateInput, "updatedAt"> {
  updatedAt: Date;
}

export interface NewFormSpec {
  title: string;
  thankYouMessage: string;
}
