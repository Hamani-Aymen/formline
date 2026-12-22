import { describe, expect, it } from "vitest";
import type { ResponseColumn, ResponseRow } from "./columns.js";
import { buildCsv, CSV_BOM, neutralizeFormula, quoteField } from "./csv.js";

function column(header: string): ResponseColumn {
  return { fieldId: header, snapshotLabel: header, header, type: "SHORT_TEXT" };
}

describe("quoteField", () => {
  it("quotes commas, quotes and line breaks and doubles inner quotes", () => {
    expect(quoteField("plain")).toBe("plain");
    expect(quoteField("a,b")).toBe('"a,b"');
    expect(quoteField('say "hi"')).toBe('"say ""hi"""');
    expect(quoteField("two\nlines")).toBe('"two\nlines"');
    expect(quoteField("cr\rhere")).toBe('"cr\rhere"');
  });

  it("quotes a field with a semicolon, so a reader that splits on `;` keeps it in one cell", () => {
    expect(quoteField("a;b")).toBe('"a;b"');
    expect(quoteField("x;=1+1")).toBe('"x;=1+1"');
  });
});

describe("neutralizeFormula", () => {
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx", "\nx"])("prefixes %j", (text) => {
    expect(neutralizeFormula(text)).toBe(`'${text}`);
  });

  it.each([" =1+1", "  +1", "\uFEFF=1", "\u00A0@x", "\u0001=1", " \t -1", "\uFEFF  =cmd"])("prefixes %j after leading BOM, space or control characters", (text) => {
    expect(neutralizeFormula(text)).toBe(`'${text}`);
  });

  it("does not prefix a semicolon, and leaves a formula character that is not leading", () => {
    expect(neutralizeFormula(";=1+1")).toBe(";=1+1");
    expect(neutralizeFormula("  a=1")).toBe("  a=1");
    expect(neutralizeFormula("   ")).toBe("   ");
  });

  it("leaves other text alone", () => {
    expect(neutralizeFormula("hello")).toBe("hello");
    expect(neutralizeFormula("a=b")).toBe("a=b");
    expect(neutralizeFormula("")).toBe("");
  });
});

describe("buildCsv", () => {
  const columns = [column("Name"), column("Score"), column("Tags")];
  const rows: ResponseRow[] = [
    { id: "1", submittedAt: new Date("2026-01-02T03:04:05.000Z"), values: ["=cmd|' /C calc'!A0", -5, ["a", "b,c"]] },
    { id: "2", submittedAt: new Date("2026-01-01T00:00:00.000Z"), values: [null, 3, null] },
  ];

  it("writes a BOM, CRLF line ends, the submitted-at column first and ISO UTC dates", () => {
    const csv = buildCsv(columns, rows);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.slice(CSV_BOM.length).split("\r\n");
    expect(lines[0]).toBe("Submitted at,Name,Score,Tags");
    expect(lines[1]).toBe(`2026-01-02T03:04:05.000Z,'=cmd|' /C calc'!A0,-5,"a, b,c"`);
    expect(lines[2]).toBe("2026-01-01T00:00:00.000Z,,3,");
    expect(lines[3]).toBe("");
  });

  it("writes numbers plain (a negative number is not prefixed) and neutralizes header labels", () => {
    const csv = buildCsv([column("=HYPERLINK(1)"), column("Score")], [{ id: "1", submittedAt: new Date(0), values: ["x", -5] }]);
    const lines = csv.slice(CSV_BOM.length).split("\r\n");
    expect(lines[0]).toBe("Submitted at,'=HYPERLINK(1),Score");
    expect(lines[1]).toBe("1970-01-01T00:00:00.000Z,x,-5");
  });

  it("writes only the header for no rows", () => {
    expect(buildCsv(columns, [])).toBe(`${CSV_BOM}Submitted at,Name,Score,Tags\r\n`);
  });
});
