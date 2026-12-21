import { MESSAGES, NO_ERRORS, type FormErrors } from "./error-messages";

// Lightweight pre-submit checks. They only stop submissions the server would certainly reject,
// so a failed form never spends the shared rate-limit budget. The server stays authoritative
// (email grammar, name limits, password blocklist).
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/;
const EMAIL_MAX_LENGTH = 254;
const PASSWORD_MIN_CODE_POINTS = 15;
const PASSWORD_MAX_CODE_POINTS = 128;

function codePointCount(value: string): number {
  return [...value.normalize("NFC")].length;
}

function emailMessage(email: string): string | null {
  const trimmed = email.trim();
  return trimmed.length <= EMAIL_MAX_LENGTH && EMAIL_SHAPE.test(trimmed) ? null : MESSAGES.email;
}

function finish(errors: FormErrors): FormErrors | null {
  return errors.name === null && errors.email === null && errors.password === null ? null : errors;
}

/** Login adds no minimum password length (D2): only "not empty". Returns `null` when valid. */
export function validateLogin(email: string, password: string): FormErrors | null {
  return finish({
    ...NO_ERRORS,
    email: emailMessage(email),
    password: password.length === 0 ? MESSAGES.passwordRequired : null,
  });
}

/** Returns `null` when valid. Name length and the blocklist are left to the server. */
export function validateRegister(name: string, email: string, password: string): FormErrors | null {
  const length = codePointCount(password);
  let passwordMessage: string | null = null;
  if (length === 0) {
    passwordMessage = MESSAGES.passwordRequired;
  } else if (length < PASSWORD_MIN_CODE_POINTS) {
    passwordMessage = MESSAGES.passwordTooShort;
  } else if (length > PASSWORD_MAX_CODE_POINTS) {
    passwordMessage = MESSAGES.passwordTooLong;
  }
  return finish({
    ...NO_ERRORS,
    name: name.trim().length === 0 ? MESSAGES.name : null,
    email: emailMessage(email),
    password: passwordMessage,
  });
}
