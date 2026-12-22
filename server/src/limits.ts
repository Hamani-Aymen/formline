// Caps and body limits for forms and submissions (docs/ai/M2-M3-plan.md, P2 to P4).

export const FORM_LIMITS = {
  maxFields: 50,
  maxOptions: 50,
  title: 200,
  description: 2000,
  label: 300,
  placeholder: 200,
  option: 200,
  thankYouMessage: 2000,
} as const;

export const ANSWER_LIMITS = {
  shortText: 500,
  longText: 5000,
  email: 254,
  ratingMin: 1,
  ratingMax: 5,
} as const;

/** Bytes. Forms are written by the signed-in owner (P2). */
export const FORMS_BODY_LIMIT_BYTES = 4 * 1024 * 1024;
/** Bytes. Public submissions are unauthenticated (P2). */
export const PUBLIC_BODY_LIMIT_BYTES = 2 * 1024 * 1024;

export const DEFAULT_FORM_TITLE = "Untitled form";
export const DEFAULT_THANK_YOU_MESSAGE = "Thanks for your response.";
