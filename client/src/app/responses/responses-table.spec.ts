import { describe, expect, it } from "vitest";
import { exportCsvPath, formatCell, isNumericColumn, pageCount } from "./responses-table";

describe("formatCell", () => {
  it("shows nothing for a missing answer, joins checkbox answers and writes numbers plainly", () => {
    expect(formatCell(null)).toBe("");
    expect(formatCell("text")).toBe("text");
    expect(formatCell(-5)).toBe("-5");
    expect(formatCell(["a", "b"])).toBe("a, b");
    expect(formatCell([])).toBe("");
  });
});

describe("pageCount", () => {
  it("is at least one page", () => {
    expect(pageCount(0, 25)).toBe(1);
    expect(pageCount(25, 25)).toBe(1);
    expect(pageCount(26, 25)).toBe(2);
    expect(pageCount(100, 10)).toBe(10);
  });
});

describe("exportCsvPath and isNumericColumn", () => {
  it("builds the same-origin export path", () => {
    expect(exportCsvPath("abc")).toBe("/api/forms/abc/submissions/export.csv");
  });

  it("treats numbers and ratings as numeric columns", () => {
    expect(isNumericColumn({ header: "n", type: "NUMBER" })).toBe(true);
    expect(isNumericColumn({ header: "r", type: "RATING" })).toBe(true);
    expect(isNumericColumn({ header: "t", type: "SHORT_TEXT" })).toBe(false);
  });
});
