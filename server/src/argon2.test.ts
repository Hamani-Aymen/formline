import * as argon2 from "argon2";
import { describe, expect, it } from "vitest";

describe("argon2 install", () => {
  it("hashes and verifies on the current Node runtime", async () => {
    const hash = await argon2.hash("module-1-argon2-check", {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    expect(hash.startsWith("$argon2id$")).toBe(true);
    await expect(argon2.verify(hash, "module-1-argon2-check")).resolves.toBe(true);
  });
});
