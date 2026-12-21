import { randomUUIDv7 } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildFieldsSnapshot, CANONICAL_FORMS, DEMO_EMAIL, DEMO_PASSWORD } from "./fixtures.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

describe("canonical fixtures", () => {
  it("has the demo identity and the two canonical forms in lock order", () => {
    expect(DEMO_EMAIL).toBe("demo@formline.app");
    expect(DEMO_PASSWORD).toBe("FormlineDemo2026!");
    expect(CANONICAL_FORMS.map((form) => form.slug)).toEqual(["beta-waitlist", "product-feedback-survey"]);
  });

  it("has 4 and 6 sample submissions with stable seed keys", () => {
    const counts = Object.fromEntries(CANONICAL_FORMS.map((form) => [form.slug, form.submissions.length]));
    expect(counts).toEqual({ "beta-waitlist": 4, "product-feedback-survey": 6 });
    const betaKeys = CANONICAL_FORMS[0]?.submissions.map((submission) => submission.seedKey);
    const feedbackKeys = CANONICAL_FORMS[1]?.submissions.map((submission) => submission.seedKey);
    expect(betaKeys).toEqual(["bw-sub-1", "bw-sub-2", "bw-sub-3", "bw-sub-4"]);
    expect(feedbackKeys).toEqual(["pf-sub-1", "pf-sub-2", "pf-sub-3", "pf-sub-4", "pf-sub-5", "pf-sub-6"]);
  });

  it("uses fixed UUIDv7-shaped, globally unique field ids and unique seed keys", () => {
    const ids = CANONICAL_FORMS.flatMap((form) => form.fields.map((field) => field.id));
    expect(ids).toHaveLength(13);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(UUID_PATTERN);
    }
    for (const form of CANONICAL_FORMS) {
      const keys = form.fields.map((field) => field.seedKey);
      expect(new Set(keys).size).toBe(keys.length);
      expect(form.fields.map((field) => field.order)).toEqual(form.fields.map((_field, index) => index));
    }
  });

  for (const form of CANONICAL_FORMS) {
    describe(form.slug, () => {
      const fieldsById = new Map(form.fields.map((field) => [field.id, field]));

      it("answers only fields of this form, with valid shapes and options", () => {
        for (const submission of form.submissions) {
          for (const [fieldId, value] of Object.entries(submission.answers)) {
            const field = fieldsById.get(fieldId);
            expect(field, `${submission.seedKey} answers unknown field ${fieldId}`).toBeDefined();
            if (field === undefined) {
              continue;
            }
            switch (field.type) {
              case "SHORT_TEXT":
              case "LONG_TEXT":
              case "EMAIL":
                expect(typeof value).toBe("string");
                break;
              case "MULTIPLE_CHOICE":
              case "DROPDOWN":
                expect(typeof value).toBe("string");
                expect(field.options).toContain(value);
                break;
              case "CHECKBOXES":
                expect(Array.isArray(value)).toBe(true);
                for (const choice of Array.isArray(value) ? (value as readonly string[]) : []) {
                  expect(field.options).toContain(choice);
                }
                break;
              case "NUMBER":
                expect(Number.isInteger(value)).toBe(true);
                break;
              case "RATING":
                expect(Number.isInteger(value)).toBe(true);
                expect(value).toBeGreaterThanOrEqual(1);
                expect(value).toBeLessThanOrEqual(5);
                break;
              case "HEADING":
                expect.unreachable(`${submission.seedKey} answers a HEADING field`);
                break;
              default: {
                const unreachable: never = field.type;
                throw new Error(`Unhandled field type ${String(unreachable)}`);
              }
            }
          }
        }
      });

      it("answers every required field in every submission", () => {
        for (const submission of form.submissions) {
          for (const field of form.fields.filter((candidate) => candidate.required)) {
            expect(submission.answers, `${submission.seedKey} misses ${field.seedKey}`).toHaveProperty([field.id]);
          }
        }
      });

      it("uses past UTC timestamps and example.com emails", () => {
        const now = Date.now();
        for (const submission of form.submissions) {
          expect(submission.submittedAt.getTime()).toBeLessThan(now);
          for (const value of Object.values(submission.answers)) {
            if (typeof value === "string" && value.includes("@")) {
              expect(value.endsWith("@example.com")).toBe(true);
            }
          }
        }
      });

      it("builds a fieldsSnapshot that equals the canonical field list", () => {
        const snapshot = buildFieldsSnapshot(form.fields);
        expect(snapshot).toHaveLength(form.fields.length);
        form.fields.forEach((field, index) => {
          expect(snapshot[index]).toEqual({
            id: field.id,
            type: field.type,
            label: field.label,
            placeholder: field.placeholder,
            required: field.required,
            options: field.options === null ? null : [...field.options],
            order: field.order,
          });
        });
      });
    });
  }
});

describe("randomUUIDv7 (the generator seed uses for FormSlug ids)", () => {
  it("yields version 7 and RFC variant values", () => {
    for (let index = 0; index < 200; index += 1) {
      expect(randomUUIDv7()).toMatch(UUID_PATTERN);
    }
  });
});
