// Pure helper for the export's memory bound. No Express and no Prisma imports.

export interface SizedRow {
  id: string;
  /** Bytes of the row's stored JSON text (`answers` plus `fieldsSnapshot`), as the database measured it. */
  size: number;
}

/**
 * Splits rows, in order, into groups whose total size stays within `byteBudget`. A group is never
 * empty, so one row larger than the budget gets a group of its own. A group never holds more than
 * `maxRows` rows.
 */
export function packBySize<T extends SizedRow>(rows: readonly T[], byteBudget: number, maxRows: number): T[][] {
  const groups: T[][] = [];
  let current: T[] = [];
  let used = 0;
  for (const row of rows) {
    if (current.length > 0 && (used + row.size > byteBudget || current.length >= maxRows)) {
      groups.push(current);
      current = [];
      used = 0;
    }
    current.push(row);
    used += row.size;
  }
  if (current.length > 0) {
    groups.push(current);
  }
  return groups;
}
