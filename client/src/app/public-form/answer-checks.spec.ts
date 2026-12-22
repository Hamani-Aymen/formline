import { describe, expect, it } from "vitest";
import type { FieldType } from "../forms/form-types";
import { ANSWER_MESSAGES, checkAnswers, type PublicField } from "./answer-checks";

function field(id: string, type: FieldType, overrides: Partial<PublicField> = {}): PublicField {
  return { id, type, label: id, placeholder: null, required: false, options: null, ...overrides };
}

const CHOICES = ["Red", "Green"];

describe("checkAnswers", () => {
  it("builds the body from valid drafts and leaves unanswered optional fields out", () => {
    const fields = [
      field("a", "SHORT_TEXT"),
      field("b", "EMAIL"),
      field("c", "NUMBER"),
      field("d", "MULTIPLE_CHOICE", { options: CHOICES }),
      field("e", "CHECKBOXES", { options: CHOICES }),
      field("f", "RATING"),
      field("g", "DROPDOWN", { options: CHOICES }),
      field("h", "HEADING"),
      field("i", "LONG_TEXT"),
    ];
    const result = checkAnswers(fields, { a: "Ada", b: " ada@example.com ", c: "12.5", d: "Red", e: ["Green", "Red", "Red"], f: 4, g: "", h: "x" });
    expect(result.errors).toEqual({});
    expect(result.answers).toEqual({ a: "Ada", b: "ada@example.com", c: 12.5, d: "Red", e: ["Green", "Red"], f: 4 });
  });

  it("requires required fields, treating whitespace, empty arrays and no choice as unanswered", () => {
    const fields = [
      field("a", "SHORT_TEXT", { required: true }),
      field("b", "CHECKBOXES", { required: true, options: CHOICES }),
      field("c", "RATING", { required: true }),
      field("d", "NUMBER", { required: true }),
    ];
    expect(checkAnswers(fields, { a: "   ", b: [], c: null, d: "" }).errors).toEqual({
      a: ANSWER_MESSAGES.required,
      b: ANSWER_MESSAGES.required,
      c: ANSWER_MESSAGES.required,
      d: ANSWER_MESSAGES.required,
    });
    expect(checkAnswers(fields, {}).errors).toHaveProperty("a");
  });

  it("explains an invalid email, number, choice and over-long text", () => {
    const fields = [
      field("a", "EMAIL"),
      field("b", "NUMBER"),
      field("c", "MULTIPLE_CHOICE", { options: CHOICES }),
      field("d", "SHORT_TEXT"),
      field("e", "LONG_TEXT"),
    ];
    const result = checkAnswers(fields, { a: "nope", b: "twelve", c: "Blue", d: "x".repeat(501), e: "x".repeat(5001) });
    expect(result.errors).toEqual({
      a: ANSWER_MESSAGES.email,
      b: ANSWER_MESSAGES.number,
      c: ANSWER_MESSAGES.choice,
      d: "Use at most 500 characters.",
      e: "Use at most 5000 characters.",
    });
    expect(result.answers).toEqual({});
  });

  it("rejects non-finite numbers and out-of-range ratings", () => {
    const fields = [field("a", "NUMBER"), field("b", "RATING")];
    expect(checkAnswers(fields, { a: "Infinity", b: 9 }).errors).toEqual({ a: ANSWER_MESSAGES.number, b: ANSWER_MESSAGES.rating });
  });

  it("rejects a whole number outside the safe-integer range, typed or numeric, and keeps the boundary and fractions", () => {
    const fields = [field("a", "NUMBER")];
    for (const accepted of ["9007199254740991", "-9007199254740991", "-0.5", "1.5", "0.1", "1e-7"]) {
      expect(checkAnswers(fields, { a: accepted }), accepted).toEqual({ answers: { a: Number(accepted) }, errors: {} });
    }
    expect(checkAnswers(fields, { a: Number.MAX_SAFE_INTEGER }).errors).toEqual({});
    for (const rejected of ["9007199254740992", "-9007199254740992", "1e21", "123456789012345678901234567890"]) {
      expect(checkAnswers(fields, { a: rejected }), rejected).toEqual({ answers: {}, errors: { a: ANSWER_MESSAGES.unsafeInteger } });
    }
    expect(checkAnswers(fields, { a: Number.MAX_SAFE_INTEGER + 1 }).errors).toEqual({ a: ANSWER_MESSAGES.unsafeInteger });
  });

  it("uses its own wording for a too-large whole number and keeps \"Enter a number.\" for text that is not a number", () => {
    const fields = [field("a", "NUMBER")];
    expect(ANSWER_MESSAGES.unsafeInteger).toBe("This whole number is too large. Enter a smaller whole number.");
    for (const notANumber of ["twelve", "1,5", "12abc", "Infinity", "-Infinity", "NaN", "0x", "1e999"]) {
      expect(checkAnswers(fields, { a: notANumber }).errors, notANumber).toEqual({ a: ANSWER_MESSAGES.number });
    }
    expect(checkAnswers(fields, { a: Number.POSITIVE_INFINITY }).errors).toEqual({ a: ANSWER_MESSAGES.number });
    expect(checkAnswers(fields, { a: Number.NaN }).errors).toEqual({ a: ANSWER_MESSAGES.number });
    expect(checkAnswers(fields, { a: "9007199254740992" }).errors).toEqual({ a: ANSWER_MESSAGES.unsafeInteger });
  });

  it("never asks for an answer to a heading", () => {
    expect(checkAnswers([field("h", "HEADING", { required: true })], {})).toEqual({ answers: {}, errors: {} });
  });
});
