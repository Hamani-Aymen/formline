import { randomInt } from "node:crypto";
import * as argon2 from "argon2";
import { describe, expect, it, vi } from "vitest";
import { hashPassword, isLockedFormatHash, verifyPassword } from "./password.js";

vi.setConfig({ testTimeout: 120_000 });

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const PASSWORD = "FormlineDemo2026!";
const LOCKED_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

type HashParts = { prefix: string; salt: string; digest: string };

function splitHash(hash: string): HashParts {
  const segments = hash.split("$");
  const salt = segments[4];
  const digest = segments[5];
  if (segments.length !== 6 || salt === undefined || digest === undefined) {
    throw new Error("Unexpected hash shape in test");
  }
  return { prefix: `$${segments[1]}$${segments[2]}$${segments[3]}`, salt, digest };
}

function join(prefix: string, salt: string, digest: string): string {
  return `${prefix}$${salt}$${digest}`;
}

function randomBase64(length: number): string {
  let value = "";
  for (let index = 0; index < length; index += 1) {
    value += BASE64_ALPHABET.charAt(randomInt(BASE64_ALPHABET.length));
  }
  return value;
}

async function freshHashes(count: number): Promise<string[]> {
  const hashes: string[] = [];
  for (let batch = 0; batch < count; batch += 20) {
    const size = Math.min(20, count - batch);
    hashes.push(...(await Promise.all(Array.from({ length: size }, () => hashPassword(PASSWORD)))));
  }
  return hashes;
}

describe("hashPassword", () => {
  it("produces the locked Argon2id encoding that verifies the password", async () => {
    const hash = await hashPassword(PASSWORD);
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/u);
    await expect(verifyPassword(hash, PASSWORD)).resolves.toBe(true);
    await expect(verifyPassword(hash, "a-different-password")).resolves.toBe(false);
  });

  it("uses a 16-byte salt (22 characters) and a 32-byte digest (43 characters)", async () => {
    const parts = splitHash(await hashPassword(PASSWORD));
    expect(parts.salt).toHaveLength(22);
    expect(parts.digest).toHaveLength(43);
  });

  it("produces different hashes for the same password (random salt)", async () => {
    const [first, second] = await freshHashes(2);
    expect(first).not.toBe(second);
  });
});

describe("NFC normalization", () => {
  const composed = "p\u00e4ssword-\u00e9-1234567";
  const decomposed = "pa\u0308ssword-e\u0301-1234567";

  it("treats composed and decomposed forms as the same password in both directions", async () => {
    expect(composed).not.toBe(decomposed);
    const fromComposed = await hashPassword(composed);
    const fromDecomposed = await hashPassword(decomposed);
    await expect(verifyPassword(fromComposed, decomposed)).resolves.toBe(true);
    await expect(verifyPassword(fromDecomposed, composed)).resolves.toBe(true);
  });
});

describe("verifyPassword", () => {
  it("does not swallow errors from argon2", async () => {
    await expect(verifyPassword("not-a-hash", PASSWORD)).rejects.toBeInstanceOf(Error);
  });

  it("never puts the input in an error message", async () => {
    const hashMarker = "marker-secret-hash-value";
    const plainMarker = "marker-secret-plain-value";
    const error = await verifyPassword(hashMarker, plainMarker).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(Error);
    const message = error instanceof Error ? error.message : "";
    expect(message).not.toContain(hashMarker);
    expect(message).not.toContain(plainMarker);
  });
});

describe("isLockedFormatHash", () => {
  it("accepts 300 fresh hashes", async () => {
    for (const hash of await freshHashes(300)) {
      expect(isLockedFormatHash(hash)).toBe(true);
    }
  });

  it("rejects the valid hash with a trailing newline or a leading space", async () => {
    const hash = await hashPassword(PASSWORD);
    expect(isLockedFormatHash(hash)).toBe(true);
    expect(isLockedFormatHash(`${hash}\n`)).toBe(false);
    expect(isLockedFormatHash(` ${hash}`)).toBe(false);
  });

  it("accepts only canonical last characters of the salt part (brute force over 64 characters)", async () => {
    const parts = splitHash(await hashPassword(PASSWORD));
    const saltBody = parts.salt.slice(0, 21);
    // 16 bytes = 128 bits in 22 characters: the last character carries 2 bits, so its index is a multiple of 16.
    const allowed = [...BASE64_ALPHABET].filter((_char, index) => index % 16 === 0);
    expect(allowed.join("")).toBe("AQgw");
    for (const char of BASE64_ALPHABET) {
      const candidate = join(parts.prefix, `${saltBody}${char}`, parts.digest);
      expect(isLockedFormatHash(candidate), `salt last character ${char}`).toBe(allowed.includes(char));
    }
  });

  it("accepts only canonical last characters of the digest part (brute force over 64 characters)", async () => {
    const parts = splitHash(await hashPassword(PASSWORD));
    const digestBody = parts.digest.slice(0, 42);
    // 32 bytes = 256 bits in 43 characters: the last character carries 4 bits, so its index is a multiple of 4.
    const allowed = [...BASE64_ALPHABET].filter((_char, index) => index % 4 === 0);
    expect(allowed.join("")).toBe("AEIMQUYcgkosw048");
    for (const char of BASE64_ALPHABET) {
      const candidate = join(parts.prefix, parts.salt, `${digestBody}${char}`);
      expect(isLockedFormatHash(candidate), `digest last character ${char}`).toBe(allowed.includes(char));
    }
  });

  describe("rejects every row of the plan matrices", () => {
    it("valid hashes with other parameters or another variant", async () => {
      const wrongParameters = await argon2.hash(PASSWORD, { type: argon2.argon2id, memoryCost: 4096, timeCost: 2, parallelism: 1 });
      const argon2i = await argon2.hash(PASSWORD, { type: argon2.argon2i, ...LOCKED_OPTIONS });
      const argon2d = await argon2.hash(PASSWORD, { type: argon2.argon2d, ...LOCKED_OPTIONS });
      for (const hash of [wrongParameters, argon2i, argon2d]) {
        await expect(argon2.verify(hash, PASSWORD)).resolves.toBe(true);
        expect(isLockedFormatHash(hash)).toBe(false);
      }
    });

    it("malformed literals", async () => {
      const parts = splitHash(await hashPassword(PASSWORD));
      const literals = [
        "",
        "not-a-hash",
        "$",
        "$argon2id$",
        "$argon2id$v=19$",
        `$argon2id$v=19$m=19456,t=2,p=1$`,
        `$argon2id$v=19$m=19456,t=2,p=1$${parts.salt}`,
        `$argon2id$v=19$m=19456,t=2,p=1$${parts.salt}$`,
        `$argon2id$v=zz$m=19456,t=2,p=1$${parts.salt}$${parts.digest}`,
        `$argon2id$v=19$m=abc,t=2,p=1$${parts.salt}$${parts.digest}`,
        `$argon2id$v=19$m=0,t=0,p=0$${parts.salt}$${parts.digest}`,
        `$argon2x$v=19$m=19456,t=2,p=1$${parts.salt}$${parts.digest}`,
        "$2b$12$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234",
      ];
      for (const literal of literals) {
        expect(isLockedFormatHash(literal), literal).toBe(false);
      }
    });

    it("locked prefix with a wrong-shaped salt or digest", async () => {
      const parts = splitHash(await hashPassword(PASSWORD));
      const shapes: string[] = [
        join(parts.prefix, parts.salt.slice(0, 20), parts.digest),
        join(parts.prefix, `${parts.salt}AAAA`.slice(0, 24), parts.digest),
        join(parts.prefix, "A", parts.digest),
        join(parts.prefix, parts.salt, parts.digest.slice(0, 38)),
        join(parts.prefix, parts.salt, `${parts.digest}${randomBase64(17)}`),
        join(parts.prefix, parts.salt, "A"),
        join(parts.prefix, parts.salt, randomBase64(100_000)),
        join(parts.prefix, `${parts.salt.slice(0, 21)}B`, parts.digest),
        join(parts.prefix, parts.salt, `${parts.digest.slice(0, 42)}B`),
        join(parts.prefix, parts.salt, `${parts.digest}=`),
        join(parts.prefix, parts.salt, `${parts.digest.slice(0, 40)}-_`),
      ];
      for (const shape of shapes) {
        expect(isLockedFormatHash(shape), shape.slice(0, 80)).toBe(false);
      }
    });
  });

  it("recognizes 50 random exact-length canonical strings as locked-format and verifyPassword returns false for each", async () => {
    const prefix = "$argon2id$v=19$m=19456,t=2,p=1";
    for (let index = 0; index < 50; index += 1) {
      const salt = `${randomBase64(21)}${"AQgw".charAt(randomInt(4))}`;
      const digest = `${randomBase64(42)}${"AEIMQUYcgkosw048".charAt(randomInt(16))}`;
      const candidate = join(prefix, salt, digest);
      expect(isLockedFormatHash(candidate)).toBe(true);
      await expect(verifyPassword(candidate, PASSWORD)).resolves.toBe(false);
    }
  });
});
