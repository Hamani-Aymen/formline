import type { ApiFailure } from "./api-types";

export interface FormErrors {
  form: string | null;
  name: string | null;
  email: string | null;
  password: string | null;
}

export const NO_ERRORS: FormErrors = {
  form: null,
  name: null,
  email: null,
  password: null,
};

export const GENERIC_MESSAGE = "Something went wrong. Try again.";

export const MESSAGES = {
  email: "Enter a valid email address.",
  name: "Enter your name (up to 100 characters).",
  passwordRequired: "Enter your password.",
  passwordTooShort: "Use at least 15 characters.",
  passwordTooLong: "Use at most 128 characters.",
  passwordCommon: "This password is too common. Choose another.",
  passwordMismatch: "Passwords do not match.",
} as const;

function fieldMessage(path: string, code: string): string {
  switch (code) {
    case "PASSWORD_TOO_SHORT":
      return MESSAGES.passwordTooShort;
    case "PASSWORD_TOO_LONG":
      return MESSAGES.passwordTooLong;
    case "PASSWORD_COMMON":
      return MESSAGES.passwordCommon;
    default:
      break;
  }
  switch (path) {
    case "email":
      return MESSAGES.email;
    case "name":
      return MESSAGES.name;
    case "password":
      return MESSAGES.passwordRequired;
    default:
      return GENERIC_MESSAGE;
  }
}

export function toFormErrors(failure: ApiFailure): FormErrors {
  switch (failure.code) {
    case "INVALID_CREDENTIALS":
      return { ...NO_ERRORS, form: "The email or password is incorrect." };
    case "EMAIL_ALREADY_REGISTERED":
      return {
        ...NO_ERRORS,
        email: "An account with this email already exists.",
      };
    case "RATE_LIMITED":
      return { ...NO_ERRORS, form: "Too many attempts. Try again later." };
    case "NETWORK":
      return {
        ...NO_ERRORS,
        form: "Cannot reach the server. Check your connection and try again.",
      };
    case "VALIDATION_FAILED": {
      const errors: FormErrors = { ...NO_ERRORS };
      for (const issue of failure.fields) {
        const message = fieldMessage(issue.path, issue.code);
        if (issue.path === "name") {
          errors.name = message;
        } else if (issue.path === "email") {
          errors.email = message;
        } else if (issue.path === "password") {
          errors.password = message;
        } else {
          errors.form = message;
        }
      }
      return errors.name === null &&
        errors.email === null &&
        errors.password === null &&
        errors.form === null
        ? { ...NO_ERRORS, form: GENERIC_MESSAGE }
        : errors;
    }
    default:
      return { ...NO_ERRORS, form: GENERIC_MESSAGE };
  }
}
