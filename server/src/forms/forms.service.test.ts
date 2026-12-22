import { describe, expect, it } from "vitest";
import { FORM_LIMITS } from "../limits.js";
import { isStorableText } from "../text.js";
import { duplicateTitle } from "./forms.service.js";

describe("duplicateTitle", () => {
  it("prefixes the title", () => {
    expect(duplicateTitle("Survey")).toBe("Copy of Survey");
  });

  it("stays within the title limit", () => {
    expect(duplicateTitle("x".repeat(FORM_LIMITS.title)).length).toBe(FORM_LIMITS.title);
  });

  it("never cuts an emoji in half", () => {
    // "Copy of " is 8 characters, so the cut lands between the two halves of the last emoji.
    const title = `${"x".repeat(FORM_LIMITS.title - 9)}😀😀`;
    const result = duplicateTitle(title);
    expect(isStorableText(result)).toBe(true);
    expect(result.length).toBeLessThanOrEqual(FORM_LIMITS.title);
  });
});
