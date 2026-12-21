import type { FormErrors } from "./error-messages";

type ErrorFieldName = "name" | "email" | "password";
type FieldName = ErrorFieldName | "confirmPassword";

/** The submitted `<form>`, or `null` when the event did not come from a real form submit. */
export function formOf(event: Event): HTMLFormElement | null {
  return event.target instanceof HTMLFormElement ? event.target : null;
}

/**
 * Reads the current value from the DOM at submit time, so browser autofill that does not fire
 * an `input` event is still sent. Falls back to the signal value without a real form.
 */
export function readField(
  form: HTMLFormElement | null,
  name: FieldName,
  fallback: string,
): string {
  const control = form?.elements.namedItem(name);
  return control instanceof HTMLInputElement ? control.value : fallback;
}

/** Moves focus to the first field that has an error, in visual order. */
export function focusFirstInvalid(
  form: HTMLFormElement | null,
  errors: FormErrors,
  order: readonly ErrorFieldName[],
): void {
  for (const name of order) {
    if (errors[name] !== null) {
      focusField(form, name);
      return;
    }
  }
}

/** Moves focus to one named field of the form, if it exists. */
export function focusField(
  form: HTMLFormElement | null,
  name: FieldName,
): void {
  const control = form?.elements.namedItem(name);
  if (control instanceof HTMLInputElement) {
    control.focus();
  }
}
