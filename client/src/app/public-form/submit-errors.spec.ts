import { describe, expect, it } from "vitest";
import { GENERIC_MESSAGE } from "../auth/error-messages";
import { describeSubmitFailure } from "./submit-errors";

const KNOWN: ReadonlySet<string> = new Set(["abc", "def", "ghi"]);

describe("describeSubmitFailure", () => {
  it("marks a missing form as unavailable", () => {
    expect(describeSubmitFailure({ code: "NOT_FOUND", fields: [] }, KNOWN)).toEqual({ unavailable: true, form: null, fields: {} });
  });

  it.each([
    ["RATE_LIMITED", "Too many submissions. Try again in a minute."],
    ["PAYLOAD_TOO_LARGE", "Your answers are too large to send."],
    ["NETWORK", "Cannot reach the server. Check your connection and try again."],
    ["INTERNAL_ERROR", GENERIC_MESSAGE],
  ])("explains %s", (code, message) => {
    expect(describeSubmitFailure({ code, fields: [] }, KNOWN)).toEqual({ unavailable: false, form: message, fields: {} });
  });

  it("maps field issues to their field ids", () => {
    const result = describeSubmitFailure({
      code: "VALIDATION_FAILED",
      fields: [
        { path: "answers.abc", code: "FIELD_REQUIRED" },
        { path: "answers.def", code: "FIELD_TOO_LONG" },
        { path: "answers.ghi", code: "FIELD_INVALID" },
      ],
    }, KNOWN);
    expect(result.form).toBeNull();
    expect(result.fields).toEqual({
      abc: "This field is required.",
      def: "This answer is too long.",
      ghi: "This answer is not valid.",
    });
  });

  it("explains an answer to a field the form no longer has", () => {
    const result = describeSubmitFailure({ code: "VALIDATION_FAILED", fields: [{ path: "answers", code: "FIELD_UNKNOWN" }] }, KNOWN);
    expect(result.form).toContain("changed after you opened it");
  });

  it("turns a message about a field that is not on the page into a message for the whole form", () => {
    const result = describeSubmitFailure({ code: "VALIDATION_FAILED", fields: [{ path: "answers.added-later", code: "FIELD_REQUIRED" }] }, KNOWN);
    expect(result.form).toContain("changed after you opened it");
    expect(result.fields).toEqual({});
  });

  it("falls back to the generic message for a validation failure without issues", () => {
    expect(describeSubmitFailure({ code: "VALIDATION_FAILED", fields: [] }, KNOWN).form).toBe(GENERIC_MESSAGE);
  });
});
