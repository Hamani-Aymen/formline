import { ApiError } from "../api-error.js";
import { normalizePassword } from "../password.js";
import { isCommonPassword } from "./password-blocklist.js";

export const PASSWORD_MIN_CODE_POINTS = 15;
export const PASSWORD_MAX_CODE_POINTS = 128;

export type PasswordPolicyCode = "PASSWORD_TOO_SHORT" | "PASSWORD_TOO_LONG" | "PASSWORD_COMMON";

// SPEC section 7: NFC first, then length counted in Unicode code points, then the blocklist.
// The length checks run before hashing, so oversized input is never hashed.
export function checkPasswordPolicy(plain: string): PasswordPolicyCode | null {
  const normalized = normalizePassword(plain);
  const length = [...normalized].length;
  if (length < PASSWORD_MIN_CODE_POINTS) {
    return "PASSWORD_TOO_SHORT";
  }
  if (length > PASSWORD_MAX_CODE_POINTS) {
    return "PASSWORD_TOO_LONG";
  }
  if (isCommonPassword(normalized)) {
    return "PASSWORD_COMMON";
  }
  return null;
}

export function passwordPolicyError(code: PasswordPolicyCode): ApiError {
  return ApiError.validation([{ path: "password", code }]);
}

// Login enforces only the maximum (D2): no minimum, so a later policy change locks nobody out.
export function exceedsPasswordMaximum(plain: string): boolean {
  return [...normalizePassword(plain)].length > PASSWORD_MAX_CODE_POINTS;
}
