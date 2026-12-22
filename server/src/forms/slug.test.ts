import { describe, expect, it } from "vitest";
import { CANONICAL_FORMS } from "../seed/fixtures.js";
import {
  deriveBaseSlug,
  isReservedSlug,
  MAX_SLUG_LENGTH,
  plainSlug,
  randomSlugSuffix,
  RESERVED_SLUGS,
  suffixedSlug,
} from "./slug.js";

describe("deriveBaseSlug", () => {
  it.each([
    ["Customer Feedback", "customer-feedback"],
    ["  Spaced   out  ", "spaced-out"],
    ["café", "cafe"],
    ["Łódź", "odz"],
    ["Straße", "stra-e"],
    ["!!! ???", "form"],
    ["", "form"],
    ["   ", "form"],
    ["--a--b--", "a-b"],
    ["日本語", "form"],
    ["Q3 2026: Plans & Goals", "q3-2026-plans-goals"],
  ])("derives %j as %j", (title, expected) => {
    expect(deriveBaseSlug(title)).toBe(expected);
  });
});

describe("plainSlug and suffixedSlug", () => {
  it("cuts a long base to 64 characters and trims a trailing hyphen", () => {
    const base = `${"a".repeat(63)}-b`;
    expect(plainSlug(base)).toBe("a".repeat(63));
    expect(plainSlug("a".repeat(100))).toHaveLength(MAX_SLUG_LENGTH);
  });

  it("shortens the base so the suffixed slug stays within 64 characters", () => {
    const slug = suffixedSlug("a".repeat(100), "k3x9");
    expect(slug).toHaveLength(MAX_SLUG_LENGTH);
    expect(slug.endsWith("-k3x9")).toBe(true);
  });

  it("trims a hyphen left at the cut before adding the suffix", () => {
    const base = `${"a".repeat(58)}-bbbbb`;
    const slug = suffixedSlug(base, "k3x9");
    expect(slug).toBe(`${"a".repeat(58)}-k3x9`);
    expect(slug).not.toContain("--");
  });

  it("appends the suffix to a short base", () => {
    expect(suffixedSlug("survey", "k3x9")).toBe("survey-k3x9");
  });
});

describe("random suffix", () => {
  it("is four lowercase alphanumeric characters", () => {
    for (let i = 0; i < 50; i += 1) {
      expect(randomSlugSuffix()).toMatch(/^[a-z0-9]{4}$/u);
    }
  });
});

describe("reserved slugs", () => {
  it("match the canonical seed fixtures, so the two lists cannot drift", () => {
    expect([...RESERVED_SLUGS].sort()).toEqual(CANONICAL_FORMS.map((form) => form.slug).sort());
  });

  it("flags only the reserved slugs", () => {
    expect(isReservedSlug("beta-waitlist")).toBe(true);
    expect(isReservedSlug("product-feedback-survey")).toBe(true);
    expect(isReservedSlug("beta-waitlist-2")).toBe(false);
  });
});
