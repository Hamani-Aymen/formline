import { HttpErrorResponse } from "@angular/common/http";
import { describe, expect, it } from "vitest";
import { readApiFailure } from "./api-types";

// The client does not filter field issue codes: every code the server sends reaches the pages.
const CODES = [
  "FIELD_INVALID",
  "FIELD_TOO_SHORT",
  "FIELD_TOO_LONG",
  "FIELD_REQUIRED",
  "FIELD_DUPLICATE",
  "FIELD_UNKNOWN",
  "FORM_EMPTY",
  "FORM_TOO_LARGE",
];

describe("readApiFailure", () => {
  it.each(CODES)("keeps the field issue code %s", (code) => {
    const error = new HttpErrorResponse({
      status: 400,
      error: { error: { code: "VALIDATION_FAILED", details: { fields: [{ path: "fields.0.label", code }] } } },
    });
    expect(readApiFailure(error)).toEqual({ code: "VALIDATION_FAILED", fields: [{ path: "fields.0.label", code }] });
  });
});
