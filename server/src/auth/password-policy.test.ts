import { describe, expect, it } from "vitest";
import { BLOCKLIST, isCommonPassword } from "./password-blocklist.js";
import { checkPasswordPolicy, exceedsPasswordMaximum } from "./password-policy.js";

describe("checkPasswordPolicy", () => {
  it("counts code points, not UTF-16 units", () => {
    // 15 emoji are 30 UTF-16 units but exactly 15 code points.
    expect(checkPasswordPolicy("😀".repeat(15))).toBeNull();
    expect(checkPasswordPolicy("😀".repeat(14))).toBe("PASSWORD_TOO_SHORT");
  });

  it("enforces the 15 and 128 boundaries", () => {
    expect(checkPasswordPolicy("a1b2c3d4e5f6g7")).toBe("PASSWORD_TOO_SHORT");
    expect(checkPasswordPolicy("q7!x9#m2$k4&z8@")).toBeNull();
    expect(checkPasswordPolicy("q".repeat(127) + "7")).toBeNull();
    expect(checkPasswordPolicy("q".repeat(128))).toBeNull();
    expect(checkPasswordPolicy("q".repeat(129))).toBe("PASSWORD_TOO_LONG");
    expect(exceedsPasswordMaximum("q".repeat(128))).toBe(false);
    expect(exceedsPasswordMaximum("q".repeat(129))).toBe(true);
  });

  it("rejects blocklisted passwords case-insensitively after NFC", () => {
    expect(checkPasswordPolicy("FormlineDemo2026!")).toBe("PASSWORD_COMMON");
    expect(checkPasswordPolicy("FORMLINEDEMO2026!")).toBe("PASSWORD_COMMON");
  });

  it("matches the whole password only", () => {
    expect(checkPasswordPolicy("FormlineDemo2026!-extra-words")).toBeNull();
  });
});

describe("password blocklist", () => {
  it("only holds entries that are at least 15 code points", () => {
    expect(BLOCKLIST.size).toBeGreaterThan(50);
    for (const entry of BLOCKLIST) {
      expect([...entry].length, entry).toBeGreaterThanOrEqual(15);
      expect(entry, entry).toBe(entry.toLowerCase());
    }
  });

  it("includes the public demo password", () => {
    expect(isCommonPassword("FormlineDemo2026!")).toBe(true);
  });
});
