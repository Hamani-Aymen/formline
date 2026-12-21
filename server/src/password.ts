import * as argon2 from "argon2";

// Locked parameters (SPEC section 7 and docs/ai/M1-module-2-plan.md 4.1).
// `saltLength` is not an option in argon2@0.45.3. The library draws a 16-byte
// salt from randomBytes(16) when no salt is passed, and tests guard that size.
const HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
} as const;

// Full structural check of the locked encoding: exact salt (16 bytes, 22 characters) and digest
// (32 bytes, 43 characters) lengths, canonical unpadded Base64 (unused trailing bits are zero, so
// the last character comes from a restricted set), no `m` flag so `$` only matches at true end of
// input, and no unbounded quantifier.
const LOCKED_FORMAT_PATTERN =
  /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{21}[AQgw]\$[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]$/u;

/**
 * The one place Unicode NFC normalization for passwords lives (SPEC section 7: NFC before the
 * length check, the blocklist check, hashing and verification). The password policy imports this
 * instead of calling `normalize` itself.
 */
export function normalizePassword(plain: string): string {
  return plain.normalize("NFC");
}

export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(normalizePassword(plain), HASH_OPTIONS);
}

/**
 * Strict: errors from argon2 (malformed encodings) propagate to the caller.
 * Callers that read stored hashes decide how to treat them (seed: `isLockedFormatHash`
 * first; login: any throw becomes the generic 401).
 */
export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  return argon2.verify(hash, normalizePassword(plain));
}

/**
 * Pure structural check against the current locked format. Never calls argon2 and never throws.
 * This is the demo-seed policy, not an acceptance rule for every real account.
 */
export function isLockedFormatHash(hash: string): boolean {
  return LOCKED_FORMAT_PATTERN.test(hash);
}
