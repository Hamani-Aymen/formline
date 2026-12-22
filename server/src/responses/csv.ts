import type { CellValue, ResponseColumn, ResponseRow } from "./columns.js";

// Pure CSV writer (plan P6 and P14). No Express and no Prisma imports.

export const CSV_BOM = "\uFEFF";
export const SUBMITTED_AT_HEADER = "Submitted at";

const FORMULA_PREFIXES = new Set(["=", "+", "-", "@", "\t", "\r", "\n"]);

/** A text that a spreadsheet could read as a formula gets a leading `'`. */
export function neutralizeFormula(text: string): string {
  const first = text.charAt(0);
  return FORMULA_PREFIXES.has(first) ? `'${text}` : text;
}

/** RFC 4180: quote a field that holds a comma, a quote, CR or LF; double inner quotes. */
export function quoteField(text: string): string {
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function cellText(value: CellValue): string {
  if (value === null) {
    return "";
  }
  // A number is written plain, so `-5` stays a number and is never prefixed.
  if (typeof value === "number") {
    return String(value);
  }
  return neutralizeFormula(Array.isArray(value) ? value.join(", ") : value);
}

function line(fields: readonly string[]): string {
  return fields.map(quoteField).join(",");
}

export function buildCsv(columns: readonly ResponseColumn[], rows: readonly ResponseRow[]): string {
  const lines = [line([SUBMITTED_AT_HEADER, ...columns.map((column) => neutralizeFormula(column.header))])];
  for (const row of rows) {
    lines.push(line([row.submittedAt.toISOString(), ...row.values.map(cellText)]));
  }
  return `${CSV_BOM}${lines.join("\r\n")}\r\n`;
}
