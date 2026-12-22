import type { AnswerValue, SnapshotField } from "../field-snapshot.js";
import type { FieldType } from "../field-types.js";

// Pure column and row shaping for the responses table and the CSV (SPEC section 4, plan P14, P16).
// No Express and no Prisma imports.

/** A field of the form as it is now. */
export interface CurrentField {
  id: string;
  type: FieldType;
  label: string;
}

/** A `(fieldId, label, type)` triple that appears in stored submissions; the list arrives in first-seen order. */
export interface SnapshotColumn {
  fieldId: string;
  label: string;
  type: FieldType;
}

export interface ResponseColumn {
  fieldId: string;
  /** The label the answers were given under. A renamed field is a second column; so is a field whose type changed. */
  snapshotLabel: string;
  /** The label to show: the snapshot label, with ` (2)`, ` (3)` for a header that repeats. */
  header: string;
  type: FieldType;
}

export type CellValue = AnswerValue | null;

export interface StoredSubmission {
  id: string;
  submittedAt: Date;
  answers: Record<string, AnswerValue>;
  snapshot: readonly SnapshotField[];
}

export interface ResponseRow {
  id: string;
  submittedAt: Date;
  values: CellValue[];
}

/**
 * Column identity is `(fieldId, snapshot label, type)`. Current fields come first in their current
 * order. Triples that exist only in older submissions follow, in the order they first appeared
 * (`historical` is already ordered by earliest submission, then snapshot position). Headings have
 * no column.
 *
 * Headers are unique. The first column with a label keeps it; a later column with the same label
 * gets ` (2)`, ` (3)` and so on, skipping any header that is already a real label or in
 * `reservedHeaders` (a fixed column the writer adds itself, such as the CSV's first one).
 */
export function buildColumns(
  current: readonly CurrentField[],
  historical: readonly SnapshotColumn[],
  reservedHeaders: readonly string[] = [],
): ResponseColumn[] {
  const seen = new Set<string>();
  const columns: ResponseColumn[] = [];
  const add = (fieldId: string, label: string, type: FieldType): void => {
    if (type === "HEADING") {
      return;
    }
    const identity = JSON.stringify([fieldId, label, type]);
    if (seen.has(identity)) {
      return;
    }
    seen.add(identity);
    columns.push({ fieldId, snapshotLabel: label, header: label, type });
  };
  for (const field of current) {
    add(field.id, field.label, field.type);
  }
  for (const pair of historical) {
    add(pair.fieldId, pair.label, pair.type);
  }

  // Real labels are never given away as a suffixed header, and the first column to use a label keeps it.
  const taken = new Set<string>([...reservedHeaders, ...columns.map((column) => column.snapshotLabel)]);
  const labelUsed = new Set<string>();
  return columns.map((column) => {
    if (!labelUsed.has(column.snapshotLabel) && !reservedHeaders.includes(column.snapshotLabel)) {
      labelUsed.add(column.snapshotLabel);
      return column;
    }
    let count = 2;
    while (taken.has(`${column.snapshotLabel} (${count})`)) {
      count += 1;
    }
    const header = `${column.snapshotLabel} (${count})`;
    taken.add(header);
    return { ...column, header };
  });
}

/** One cell per column: the answer, if this submission was made under that exact `(fieldId, label, type)`. */
export function buildRow(columns: readonly ResponseColumn[], submission: StoredSubmission): ResponseRow {
  const values = columns.map((column): CellValue => {
    const stored = submission.snapshot.find((field) => field.id === column.fieldId && field.label === column.snapshotLabel && field.type === column.type);
    if (stored === undefined) {
      return null;
    }
    return submission.answers[column.fieldId] ?? null;
  });
  return { id: submission.id, submittedAt: submission.submittedAt, values };
}
