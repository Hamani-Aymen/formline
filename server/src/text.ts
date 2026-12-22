import { z } from "zod";

// Text the database can store. PostgreSQL text and jsonb reject U+0000, and a lone surrogate has
// no UTF-8 form (the driver would silently replace it). Pure module: no Express, no Prisma.

/** With the `u` flag a surrogate matches only when it is unpaired; a valid pair is one code point. */
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;

export function isStorableText(value: string): boolean {
  return !value.includes("\u0000") && !LONE_SURROGATE.test(value);
}

/** A string of at most `max` characters that the database can store. A refused one is `FIELD_INVALID`. */
export function storableString(max: number): z.ZodString {
  return z.string().max(max).refine(isStorableText);
}
