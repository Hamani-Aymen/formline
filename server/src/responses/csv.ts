import type { CellValue, ResponseColumn, ResponseRow } from "./columns.js";

// Pure CSV writer (plan P6 and P14). No Express and no Prisma imports.
//
// Contract: comma delimiter, a leading UTF-8 BOM, CRLF line ends, RFC 4180 quoting, and a leading
// `'` on a text a spreadsheet could read as a formula. Excel, Google Sheets and LibreOffice read
// the file when it is imported as UTF-8 with a comma delimiter.

export const CSV_BOM = "\uFEFF";
export const CSV_LINE_END = "\r\n";
export const SUBMITTED_AT_HEADER = "Submitted at";

const FORMULA_PREFIXES = new Set(["=", "+", "-", "@"]);
/** What a spreadsheet may skip before it decides what a cell holds: BOM, white space, control characters. */
const SKIPPED_LEADING = /^[\s\p{Cc}\uFEFF]*/u;

/**
 * A text that a spreadsheet could read as a formula gets a leading `'`. The check looks past a
 * leading BOM, white space and control characters (` =1+1` is still a formula in some programs).
 * A text whose first character is a tab, CR or LF is prefixed too: some programs start a formula
 * from those.
 */
export function neutralizeFormula(text: string): string {
  const first = text.charAt(0);
  if (first === "\t" || first === "\r" || first === "\n") {
    return `'${text}`;
  }
  const skipped = SKIPPED_LEADING.exec(text)?.[0].length ?? 0;
  return FORMULA_PREFIXES.has(text.charAt(skipped)) ? `'${text}` : text;
}

/**
 * RFC 4180: quote a field that holds a comma, a quote, CR or LF; double inner quotes. A field with
 * a semicolon is quoted too, so a program that reads the file with a `;` delimiter does not split
 * it into cells (and so does not turn the tail into a formula).
 */
export function quoteField(text: string): string {
  return /[",;\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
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

/** The header line, without its line end. */
export function csvHeaderLine(columns: readonly ResponseColumn[]): string {
  return line([SUBMITTED_AT_HEADER, ...columns.map((column) => neutralizeFormula(column.header))]);
}

/** One data line, without its line end. */
export function csvRowLine(row: ResponseRow): string {
  return line([row.submittedAt.toISOString(), ...row.values.map(cellText)]);
}

export function buildCsv(columns: readonly ResponseColumn[], rows: readonly ResponseRow[]): string {
  const lines = [csvHeaderLine(columns), ...rows.map(csvRowLine)];
  return `${CSV_BOM}${lines.join(CSV_LINE_END)}${CSV_LINE_END}`;
}
