import { randomInt } from "node:crypto";

// Pure slug rules (SPEC section 4). No Express and no Prisma imports.

export const MAX_SLUG_LENGTH = 64;
export const SLUG_SUFFIX_LENGTH = 4;
/** Retries after the first attempt (SPEC: retry at most 8 times, then reject the create). */
export const MAX_SLUG_RETRIES = 8;

/**
 * The two canonical demo slugs. Ordinary creates never use them (SPEC section 4). A test compares
 * this list with the seed fixtures so the two cannot drift apart.
 */
export const RESERVED_SLUGS: readonly string[] = ["product-feedback-survey", "beta-waitlist"];

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** NFD, remove combining marks, trim, lowercase, runs outside `[a-z0-9]` to `-`, trim hyphens. Empty becomes `form`. */
export function deriveBaseSlug(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return slug === "" ? "form" : slug;
}

function trimTrailingHyphens(value: string): string {
  return value.replace(/-+$/u, "");
}

/** The requested slug: the base, cut to 64 characters, with a trailing hyphen trimmed. */
export function plainSlug(base: string): string {
  return trimTrailingHyphens(base.slice(0, MAX_SLUG_LENGTH));
}

/** `base-suffix` in at most 64 characters: the base is shortened first, then a trailing hyphen is trimmed. */
export function suffixedSlug(base: string, suffix: string): string {
  const room = MAX_SLUG_LENGTH - 1 - suffix.length;
  return `${trimTrailingHyphens(base.slice(0, room))}-${suffix}`;
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.includes(slug);
}

/** Four lowercase alphanumeric characters from the CSPRNG (`randomInt` is unbiased). */
export function randomSlugSuffix(): string {
  let suffix = "";
  for (let i = 0; i < SLUG_SUFFIX_LENGTH; i += 1) {
    suffix += ALPHABET.charAt(randomInt(ALPHABET.length));
  }
  return suffix;
}
