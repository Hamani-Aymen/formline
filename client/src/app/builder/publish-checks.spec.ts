import { describe, expect, it } from "vitest";
import type { FieldType } from "../forms/form-types";
import { createField, type EditorField } from "./editor-state";
import { describeProblem, estimateMaxSubmissionBytes, publishProblems } from "./publish-checks";

function field(type: FieldType, overrides: Partial<EditorField> = {}): EditorField {
  return { ...createField(type), label: "Label", ...overrides };
}

describe("publishProblems", () => {
  it("accepts a normal form", () => {
    expect(publishProblems([field("SHORT_TEXT"), field("DROPDOWN", { options: ["a", "b"] }), field("HEADING")])).toEqual([]);
  });

  it("reports an empty form, blank labels and choice problems with the block index", () => {
    expect(publishProblems([])).toEqual([{ code: "FORM_EMPTY", fieldIndex: null }]);
    expect(publishProblems([field("SHORT_TEXT", { label: "  " })])).toEqual([{ code: "LABEL_REQUIRED", fieldIndex: 0 }]);
    expect(publishProblems([field("DROPDOWN", { options: [] })])).toEqual([{ code: "OPTIONS_REQUIRED", fieldIndex: 0 }]);
    expect(publishProblems([field("CHECKBOXES", { options: ["a", " "] })])).toEqual([{ code: "OPTION_BLANK", fieldIndex: 0 }]);
    expect(publishProblems([field("MULTIPLE_CHOICE", { options: ["a", "b", "a"] })])).toEqual([
      { code: "OPTION_DUPLICATE", fieldIndex: 0 },
    ]);
  });

  it("reports a form whose worst-case submission is larger than the public limit", () => {
    const heavy = Array.from({ length: 50 }, () =>
      field("CHECKBOXES", { options: Array.from({ length: 50 }, (_, j) => `${j}`.padEnd(200, "x")) }),
    );
    expect(publishProblems(heavy)).toContainEqual({ code: "FORM_TOO_LARGE", fieldIndex: null });
  });
});

describe("estimateMaxSubmissionBytes", () => {
  it("matches the server's estimate (the same constants are pinned in server/src/forms/publish-checks.test.ts)", () => {
    const longText = Array.from({ length: 50 }, () => field("LONG_TEXT"));
    expect(estimateMaxSubmissionBytes(longText)).toBe(1_502_164);
  });

  it("does not count headings", () => {
    expect(estimateMaxSubmissionBytes([field("HEADING")])).toBe(64);
  });
});

describe("describeProblem", () => {
  it("writes a plain sentence for every problem, with 1-based block numbers", () => {
    expect(describeProblem({ code: "FORM_EMPTY", fieldIndex: null })).toBe("Add at least one block.");
    expect(describeProblem({ code: "LABEL_REQUIRED", fieldIndex: 2 })).toBe("Block 3: add a label.");
    expect(describeProblem({ code: "OPTIONS_REQUIRED", fieldIndex: 0 })).toBe("Block 1: add at least one option.");
    expect(describeProblem({ code: "OPTION_BLANK", fieldIndex: 0 })).toBe("Block 1: an option is empty.");
    expect(describeProblem({ code: "OPTION_DUPLICATE", fieldIndex: 0 })).toBe("Block 1: an option is repeated.");
    expect(describeProblem({ code: "FORM_TOO_LARGE", fieldIndex: null })).toContain("too large");
  });
});
