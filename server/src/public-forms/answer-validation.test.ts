import { describe, expect, it } from "vitest";
import type { FieldType } from "../field-types.js";
import { validateAnswers, type AnswerField } from "./answer-validation.js";

function field(id: string, type: FieldType, overrides: Partial<AnswerField> = {}): AnswerField {
  return { id, type, required: false, options: null, ...overrides };
}

const CHOICES = ["Red", "Green", "Blue"];

describe("validateAnswers", () => {
  it("accepts a valid answer for every type and omits unanswered optional fields", () => {
    const fields = [
      field("a", "SHORT_TEXT"),
      field("b", "LONG_TEXT"),
      field("c", "EMAIL"),
      field("d", "NUMBER"),
      field("e", "MULTIPLE_CHOICE", { options: CHOICES }),
      field("f", "CHECKBOXES", { options: CHOICES }),
      field("g", "DROPDOWN", { options: CHOICES }),
      field("h", "RATING"),
      field("i", "HEADING"),
      field("j", "SHORT_TEXT"),
    ];
    const result = validateAnswers(fields, {
      a: "hello",
      b: "long\ntext",
      c: "  me@example.com ",
      d: -3.5,
      e: "Red",
      f: ["Blue", "Red"],
      g: "Green",
      h: 5,
    });
    expect(result).toEqual({
      ok: true,
      answers: { a: "hello", b: "long\ntext", c: "me@example.com", d: -3.5, e: "Red", f: ["Blue", "Red"], g: "Green", h: 5 },
    });
  });

  it("requires required fields, including whitespace-only and empty answers", () => {
    const fields = [field("a", "SHORT_TEXT", { required: true }), field("b", "CHECKBOXES", { required: true, options: CHOICES })];
    expect(validateAnswers(fields, {})).toEqual({
      ok: false,
      issues: [
        { path: "answers.a", code: "FIELD_REQUIRED" },
        { path: "answers.b", code: "FIELD_REQUIRED" },
      ],
    });
    expect(validateAnswers(fields, { a: "   ", b: [] })).toEqual({
      ok: false,
      issues: [
        { path: "answers.a", code: "FIELD_REQUIRED" },
        { path: "answers.b", code: "FIELD_REQUIRED" },
      ],
    });
  });

  it("treats an empty optional answer as unanswered (no key)", () => {
    const fields = [field("a", "SHORT_TEXT"), field("b", "NUMBER"), field("c", "CHECKBOXES", { options: CHOICES })];
    expect(validateAnswers(fields, { a: "  ", b: "", c: [] })).toEqual({ ok: true, answers: {} });
  });

  it("rejects null, wrong types and unknown keys without echoing values", () => {
    const fields = [field("a", "SHORT_TEXT"), field("b", "NUMBER")];
    expect(validateAnswers(fields, { a: null })).toEqual({ ok: false, issues: [{ path: "answers.a", code: "FIELD_INVALID" }] });
    expect(validateAnswers(fields, { b: "12" })).toEqual({ ok: false, issues: [{ path: "answers.b", code: "FIELD_INVALID" }] });
    expect(validateAnswers(fields, { a: 5 })).toEqual({ ok: false, issues: [{ path: "answers.a", code: "FIELD_INVALID" }] });
    expect(validateAnswers(fields, { zzz: "secret" })).toEqual({
      ok: false,
      issues: [{ path: "answers", code: "FIELD_UNKNOWN" }],
    });
  });

  it("enforces length caps", () => {
    const fields = [field("a", "SHORT_TEXT"), field("b", "LONG_TEXT"), field("c", "EMAIL")];
    expect(validateAnswers(fields, { a: "x".repeat(500), b: "x".repeat(5000) }).ok).toBe(true);
    expect(validateAnswers(fields, { a: "x".repeat(501) })).toEqual({
      ok: false,
      issues: [{ path: "answers.a", code: "FIELD_TOO_LONG" }],
    });
    expect(validateAnswers(fields, { b: "x".repeat(5001) })).toEqual({
      ok: false,
      issues: [{ path: "answers.b", code: "FIELD_TOO_LONG" }],
    });
    expect(validateAnswers(fields, { c: `${"x".repeat(250)}@e.co` })).toEqual({
      ok: false,
      issues: [{ path: "answers.c", code: "FIELD_TOO_LONG" }],
    });
  });

  it("validates email format", () => {
    const fields = [field("c", "EMAIL")];
    expect(validateAnswers(fields, { c: "not-an-email" })).toEqual({ ok: false, issues: [{ path: "answers.c", code: "FIELD_INVALID" }] });
    expect(validateAnswers(fields, { c: "a@b" }).ok).toBe(false);
  });

  it("accepts only finite numbers for NUMBER", () => {
    const fields = [field("d", "NUMBER")];
    expect(validateAnswers(fields, { d: 0 }).ok).toBe(true);
    expect(validateAnswers(fields, { d: Number.POSITIVE_INFINITY }).ok).toBe(false);
    expect(validateAnswers(fields, { d: Number.NaN }).ok).toBe(false);
    expect(validateAnswers(fields, { d: true }).ok).toBe(false);
  });

  it("rejects a whole number outside the safe-integer range and keeps the boundary and fractions", () => {
    const fields = [field("d", "NUMBER")];
    const accepted = [Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER, -0.5, 1.5, 0.1, 1e-7, 123456789.123456];
    for (const value of accepted) {
      expect(validateAnswers(fields, { d: value }), String(value)).toEqual({ ok: true, answers: { d: value } });
    }
    const rejected = [Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1, 2 ** 60, 1e21, -1e21, Number.MAX_VALUE];
    for (const value of rejected) {
      expect(validateAnswers(fields, { d: value }), String(value)).toEqual({ ok: false, issues: [{ path: "answers.d", code: "FIELD_INVALID" }] });
    }
  });

  it("accepts a choice only from the options, and checkboxes without duplicates", () => {
    const fields = [field("e", "MULTIPLE_CHOICE", { options: CHOICES }), field("f", "CHECKBOXES", { options: CHOICES })];
    expect(validateAnswers(fields, { e: "Purple" }).ok).toBe(false);
    expect(validateAnswers(fields, { f: ["Red", "Red"] }).ok).toBe(false);
    expect(validateAnswers(fields, { f: ["Red", "Purple"] }).ok).toBe(false);
    expect(validateAnswers(fields, { f: "Red" }).ok).toBe(false);
  });

  it("accepts a rating only as an integer from 1 to 5", () => {
    const fields = [field("h", "RATING")];
    for (const good of [1, 2, 3, 4, 5]) {
      expect(validateAnswers(fields, { h: good }).ok).toBe(true);
    }
    for (const bad of [0, 6, 2.5, "3", -1]) {
      expect(validateAnswers(fields, { h: bad }).ok).toBe(false);
    }
  });

  it("rejects any answer to a heading", () => {
    const fields = [field("i", "HEADING")];
    expect(validateAnswers(fields, { i: "text" })).toEqual({ ok: false, issues: [{ path: "answers.i", code: "FIELD_INVALID" }] });
    expect(validateAnswers(fields, { i: "" }).ok).toBe(false);
  });
});
