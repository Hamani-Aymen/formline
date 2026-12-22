import type { FieldType } from "../forms/form-types";

// Shapes of the responses API and the pure helpers the table uses.

export type CellValue = string | number | string[] | null;

export interface ResponseColumn {
  header: string;
  type: FieldType;
}

export interface ResponseRow {
  id: string;
  submittedAt: string;
  values: CellValue[];
}

export interface ResponsesPage {
  columns: ResponseColumn[];
  rows: ResponseRow[];
  total: number;
  page: number;
  pageSize: number;
  lastSubmittedAt: string | null;
}

/** What a table cell shows: nothing for a missing answer, checkbox answers joined with commas. */
export function formatCell(value: CellValue): string {
  if (value === null) {
    return "";
  }
  return Array.isArray(value) ? value.join(", ") : String(value);
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function exportCsvPath(formId: string): string {
  return `/api/forms/${formId}/submissions/export.csv`;
}

export function isNumericColumn(column: ResponseColumn): boolean {
  return column.type === "NUMBER" || column.type === "RATING";
}
