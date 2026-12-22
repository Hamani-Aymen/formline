import { describe, expect, it } from "vitest";
import { FIELD_TYPES } from "../field-types.js";
import { FORM_LIMITS, PUBLIC_BODY_LIMIT_BYTES } from "../limits.js";
import { duplicateIdIssues, estimateMaxSubmissionBytes, publishIssues } from "./publish-checks.js";
import type { FieldInput } from "./types.js";

function field(overrides: Partial<FieldInput> = {}): FieldInput {
  return { type: "SHORT_TEXT", label: "Name", placeholder: null, required: false, options: null, ...overrides };
}

describe("publishIssues", () => {
  it("accepts a normal form", () => {
    expect(
      publishIssues([
        field(),
        field({ type: "MULTIPLE_CHOICE", label: "Pick", options: ["A", "B"] }),
        field({ type: "HEADING", label: "Section" }),
      ]),
    ).toEqual([]);
  });

  it("rejects a form without fields", () => {
    expect(publishIssues([])).toEqual([{ path: "fields", code: "FORM_EMPTY" }]);
  });

  it("rejects a blank label", () => {
    expect(publishIssues([field({ label: "   " })])).toEqual([{ path: "fields.0.label", code: "FIELD_REQUIRED" }]);
  });

  it("rejects a choice field with no options, a blank option or a duplicate option", () => {
    expect(publishIssues([field({ type: "DROPDOWN", options: [] })])).toEqual([
      { path: "fields.0.options", code: "FIELD_REQUIRED" },
    ]);
    expect(publishIssues([field({ type: "CHECKBOXES", options: ["A", " "] })])).toEqual([
      { path: "fields.0.options.1", code: "FIELD_REQUIRED" },
    ]);
    expect(publishIssues([field({ type: "CHECKBOXES", options: ["A", "B", "A"] })])).toEqual([
      { path: "fields.0.options.2", code: "FIELD_DUPLICATE" },
    ]);
  });

  it("rejects a form whose worst-case submission could exceed the public limit", () => {
    const fields = Array.from({ length: FORM_LIMITS.maxFields }, (_, i) =>
      field({ type: "CHECKBOXES", label: `F${i}`, options: Array.from({ length: 50 }, (_o, j) => `${j}`.padEnd(200, "x")) }),
    );
    expect(publishIssues(fields)).toContainEqual({ path: "fields", code: "FORM_TOO_LARGE" });
  });

  it("passes 50 long-text fields (about 1.5 MB worst case)", () => {
    const fields = Array.from({ length: FORM_LIMITS.maxFields }, (_, i) => field({ type: "LONG_TEXT", label: `F${i}` }));
    expect(publishIssues(fields)).toEqual([]);
    expect(estimateMaxSubmissionBytes(fields)).toBeLessThan(PUBLIC_BODY_LIMIT_BYTES);
    // Pinned so the client mirror (client/src/app/builder/publish-checks.ts) cannot drift: its spec pins the same number.
    expect(estimateMaxSubmissionBytes(fields)).toBe(1_502_164);
  });
});

describe("estimateMaxSubmissionBytes", () => {
  function escapedBytes(value: unknown): number {
    // The worst case JSON can write for a character is six bytes (\u00XX), so the longest valid
    // value is built from characters that escape to six bytes.
    return Buffer.byteLength(JSON.stringify(value), "utf8");
  }

  it("bounds the largest valid submission for a form of every field type", () => {
    const longest = "\u0001"; // escapes to \u0001 (six bytes)
    const options = Array.from({ length: 50 }, (_, i) => `${i}`.padEnd(200, "\u0001"));
    const fields: FieldInput[] = FIELD_TYPES.map((type, i) => {
      const choice = type === "MULTIPLE_CHOICE" || type === "CHECKBOXES" || type === "DROPDOWN";
      return field({ type, label: `F${i}`, options: choice ? options : null });
    });
    const ids = fields.map(() => "00000000-0000-7000-8000-000000000000");
    const answers: Record<string, unknown> = {};
    fields.forEach((f, i) => {
      const id = `${ids[i]?.slice(0, -2)}${String(i).padStart(2, "0")}`;
      switch (f.type) {
        case "SHORT_TEXT":
          answers[id] = longest.repeat(500);
          break;
        case "LONG_TEXT":
          answers[id] = longest.repeat(5000);
          break;
        case "EMAIL":
          answers[id] = longest.repeat(254);
          break;
        case "NUMBER":
          answers[id] = -1.7976931348623157e308;
          break;
        case "RATING":
          answers[id] = 5;
          break;
        case "MULTIPLE_CHOICE":
        case "DROPDOWN":
          answers[id] = options[0];
          break;
        case "CHECKBOXES":
          answers[id] = options;
          break;
        case "HEADING":
          break;
        default: {
          const unreachable: never = f.type;
          throw new Error(`unhandled field type ${String(unreachable)}`);
        }
      }
    });
    expect(estimateMaxSubmissionBytes(fields)).toBeGreaterThanOrEqual(escapedBytes({ answers }));
  });

  it("keeps the largest valid form that is accepted at publish within the public limit", () => {
    // 50 fields of the heaviest accepted kind stay under the limit; the check refuses anything above it.
    const fields = Array.from({ length: FORM_LIMITS.maxFields }, (_, i) => field({ type: "LONG_TEXT", label: `F${i}` }));
    expect(estimateMaxSubmissionBytes(fields)).toBeLessThanOrEqual(PUBLIC_BODY_LIMIT_BYTES);
  });
});

describe("duplicateIdIssues", () => {
  it("flags a repeated field id", () => {
    const id = "00000000-0000-7000-8000-000000000001";
    expect(duplicateIdIssues([field({ id }), field({ id })])).toEqual([{ path: "fields.1.id", code: "FIELD_DUPLICATE" }]);
  });

  it("ignores new fields without an id", () => {
    expect(duplicateIdIssues([field(), field()])).toEqual([]);
  });
});
