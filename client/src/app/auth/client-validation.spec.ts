import { describe, expect, it } from "vitest";
import { validateLogin, validateRegister } from "./client-validation";

describe("validateLogin", () => {
  it("accepts any non-empty password, with no minimum length (D2)", () => {
    expect(validateLogin("a@example.com", "x")).toBeNull();
  });

  it.each([
    "",
    "   ",
    "no-at-sign",
    "a b@example.com",
    "@example.com",
    "a@",
    "a@@example.com",
    "a@b@example.com",
    `${"a".repeat(250)}@b.co`,
  ])("rejects the email %j", (email) => {
    expect(validateLogin(email, "password")?.email).toBe("Enter a valid email address.");
  });

  it("rejects an empty password", () => {
    expect(validateLogin("a@example.com", "")?.password).toBe("Enter your password.");
  });
});

describe("validateRegister", () => {
  const email = "a@example.com";

  it("accepts a valid form", () => {
    expect(validateRegister("A", email, "a".repeat(15))).toBeNull();
    expect(validateRegister("A", email, "a".repeat(128))).toBeNull();
  });

  it("counts Unicode code points, not UTF-16 units", () => {
    expect(validateRegister("A", email, "😀".repeat(15))).toBeNull();
    expect(validateRegister("A", email, "😀".repeat(14))?.password).toBe("Use at least 15 characters.");
    expect(validateRegister("A", email, "😀".repeat(129))?.password).toBe("Use at most 128 characters.");
  });

  it("counts the NFC form, like the server", () => {
    // 15 characters written with combining marks collapse to 15 precomposed code points.
    expect(validateRegister("A", email, "e\u0301".repeat(15))).toBeNull();
    expect(validateRegister("A", email, "e\u0301".repeat(14))?.password).toBe("Use at least 15 characters.");
  });

  it("rejects a blank name but leaves name length to the server", () => {
    expect(validateRegister("   ", email, "a".repeat(15))?.name).toBe("Enter your name (up to 100 characters).");
    expect(validateRegister("n".repeat(500), email, "a".repeat(15))).toBeNull();
  });
});
