import type { AnswerValue, SnapshotField } from "../field-snapshot.js";
import type { FieldType } from "../field-types.js";

export interface PublicField {
  id: string;
  type: FieldType;
  label: string;
  placeholder: string | null;
  required: boolean;
  options: string[] | null;
}

/** What a respondent sees. Never includes the owner, the status or the internal form id. */
export interface PublicForm {
  title: string;
  description: string | null;
  fields: PublicField[];
}

/** A published form, locked `FOR SHARE`, as seen inside the submission transaction. */
export interface SubmissionTarget {
  formId: string;
  thankYouMessage: string;
  fields: PublicField[];
}

export interface SubmissionWrite {
  answers: Record<string, AnswerValue>;
  fieldsSnapshot: SnapshotField[];
}
