// Canonical demo fixtures (docs/ai/M1-module-2-plan.md 4.5, owner decision D3).
// Fictional people only; every email uses example.com.

export const DEMO_EMAIL = "demo@formline.app";
export const DEMO_NAME = "Demo User";
export const DEMO_PASSWORD = "FormlineDemo2026!";

export type FieldTypeName =
  | "SHORT_TEXT"
  | "LONG_TEXT"
  | "EMAIL"
  | "NUMBER"
  | "MULTIPLE_CHOICE"
  | "CHECKBOXES"
  | "DROPDOWN"
  | "RATING"
  | "HEADING";

export type AnswerValue = string | number | readonly string[];

export type SeedFieldFixture = {
  readonly id: string;
  readonly seedKey: string;
  readonly type: FieldTypeName;
  readonly label: string;
  readonly placeholder: string | null;
  readonly required: boolean;
  readonly options: readonly string[] | null;
  readonly order: number;
};

export type SeedSubmissionFixture = {
  readonly seedKey: string;
  readonly submittedAt: Date;
  /** Keyed by field id. */
  readonly answers: Readonly<Record<string, AnswerValue>>;
};

export type SeedFormFixture = {
  readonly slug: "beta-waitlist" | "product-feedback-survey";
  readonly title: string;
  readonly description: string;
  readonly thankYouMessage: string;
  readonly fields: readonly SeedFieldFixture[];
  readonly submissions: readonly SeedSubmissionFixture[];
};

/** Shape of one entry in `Submission.fieldsSnapshot` (SPEC line 91). */
export type FieldSnapshot = {
  id: string;
  type: FieldTypeName;
  label: string;
  placeholder: string | null;
  required: boolean;
  options: string[] | null;
  order: number;
};

export function buildFieldsSnapshot(fields: readonly SeedFieldFixture[]): FieldSnapshot[] {
  return fields.map((field) => ({
    id: field.id,
    type: field.type,
    label: field.label,
    placeholder: field.placeholder,
    required: field.required,
    options: field.options === null ? null : [...field.options],
    order: field.order,
  }));
}

function fieldId(suffix: string): string {
  return `019b3c00-0000-7000-8000-0000000000${suffix}`;
}

type FieldInput = {
  readonly suffix: string;
  readonly seedKey: string;
  readonly type: FieldTypeName;
  readonly label: string;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly options?: readonly string[];
};

function buildFields(inputs: readonly FieldInput[]): readonly SeedFieldFixture[] {
  return inputs.map((input, order) => ({
    id: fieldId(input.suffix),
    seedKey: input.seedKey,
    type: input.type,
    label: input.label,
    placeholder: input.placeholder ?? null,
    required: input.required ?? false,
    options: input.options ?? null,
    order,
  }));
}

function buildSubmission(
  fields: readonly SeedFieldFixture[],
  seedKey: string,
  submittedAtIso: string,
  answersBySeedKey: Readonly<Record<string, AnswerValue>>,
): SeedSubmissionFixture {
  const idBySeedKey = new Map(fields.map((field) => [field.seedKey, field.id]));
  const answers: Record<string, AnswerValue> = {};
  for (const [fieldSeedKey, value] of Object.entries(answersBySeedKey)) {
    const id = idBySeedKey.get(fieldSeedKey);
    if (id === undefined) {
      throw new Error(`Fixture ${seedKey} answers unknown field ${fieldSeedKey}`);
    }
    answers[id] = value;
  }
  return { seedKey, submittedAt: new Date(submittedAtIso), answers };
}

const PRODUCT_FEEDBACK_FIELDS = buildFields([
  { suffix: "01", seedKey: "pf-heading", type: "HEADING", label: "Your experience" },
  { suffix: "02", seedKey: "pf-name", type: "SHORT_TEXT", label: "Your name", placeholder: "Jane Doe" },
  { suffix: "03", seedKey: "pf-email", type: "EMAIL", label: "Email", placeholder: "you@example.com" },
  { suffix: "04", seedKey: "pf-rating", type: "RATING", label: "How satisfied are you overall?", required: true },
  {
    suffix: "05",
    seedKey: "pf-frequency",
    type: "MULTIPLE_CHOICE",
    label: "How often do you use Formline?",
    required: true,
    options: ["Daily", "Weekly", "Monthly", "Rarely"],
  },
  {
    suffix: "06",
    seedKey: "pf-features",
    type: "CHECKBOXES",
    label: "Which features do you use?",
    options: ["Form builder", "Shareable links", "Responses table", "CSV export"],
  },
  {
    suffix: "07",
    seedKey: "pf-role",
    type: "DROPDOWN",
    label: "What best describes your role?",
    options: ["Founder", "Designer", "Developer", "Marketer", "Other"],
  },
  {
    suffix: "08",
    seedKey: "pf-improve",
    type: "LONG_TEXT",
    label: "What should we improve?",
    placeholder: "Share anything on your mind",
  },
]);

const PRODUCT_FEEDBACK_SUBMISSIONS: readonly SeedSubmissionFixture[] = [
  buildSubmission(PRODUCT_FEEDBACK_FIELDS, "pf-sub-1", "2026-11-03T09:12:00Z", {
    "pf-name": "Amira Haddad",
    "pf-email": "amira.haddad@example.com",
    "pf-rating": 5,
    "pf-frequency": "Daily",
    "pf-features": ["Form builder", "Shareable links", "CSV export"],
    "pf-role": "Founder",
    "pf-improve": "Conditional logic would make this perfect.",
  }),
  buildSubmission(PRODUCT_FEEDBACK_FIELDS, "pf-sub-2", "2026-11-05T14:40:00Z", {
    "pf-name": "Lukas Weber",
    "pf-rating": 4,
    "pf-frequency": "Weekly",
    "pf-features": ["Form builder", "Responses table"],
    "pf-role": "Developer",
    "pf-improve": "More export formats.",
  }),
  buildSubmission(PRODUCT_FEEDBACK_FIELDS, "pf-sub-3", "2026-11-09T11:05:00Z", {
    "pf-rating": 3,
    "pf-frequency": "Monthly",
    "pf-features": ["Shareable links"],
    "pf-role": "Marketer",
  }),
  buildSubmission(PRODUCT_FEEDBACK_FIELDS, "pf-sub-4", "2026-11-12T16:22:00Z", {
    "pf-name": "Priya Nair",
    "pf-email": "priya.nair@example.com",
    "pf-rating": 5,
    "pf-frequency": "Weekly",
    "pf-features": ["Form builder", "Shareable links", "Responses table", "CSV export"],
    "pf-role": "Designer",
    "pf-improve": "Custom themes, please.",
  }),
  buildSubmission(PRODUCT_FEEDBACK_FIELDS, "pf-sub-5", "2026-11-18T08:51:00Z", {
    "pf-rating": 2,
    "pf-frequency": "Rarely",
    "pf-role": "Other",
    "pf-improve": "Setup took longer than expected.",
  }),
  buildSubmission(PRODUCT_FEEDBACK_FIELDS, "pf-sub-6", "2026-11-24T19:30:00Z", {
    "pf-name": "Tomas Silva",
    "pf-rating": 4,
    "pf-frequency": "Daily",
    "pf-features": ["Form builder", "CSV export"],
    "pf-role": "Developer",
  }),
];

const BETA_WAITLIST_FIELDS = buildFields([
  { suffix: "11", seedKey: "bw-name", type: "SHORT_TEXT", label: "Full name", required: true, placeholder: "Jane Doe" },
  {
    suffix: "12",
    seedKey: "bw-email",
    type: "EMAIL",
    label: "Work email",
    required: true,
    placeholder: "you@example.com",
  },
  { suffix: "13", seedKey: "bw-team-size", type: "NUMBER", label: "Team size", placeholder: "5" },
  {
    suffix: "14",
    seedKey: "bw-use-case",
    type: "DROPDOWN",
    label: "Primary use case",
    required: true,
    options: ["Customer feedback", "Event registration", "Lead capture", "Internal requests", "Other"],
  },
  { suffix: "15", seedKey: "bw-notes", type: "LONG_TEXT", label: "Anything else we should know?" },
]);

const BETA_WAITLIST_SUBMISSIONS: readonly SeedSubmissionFixture[] = [
  buildSubmission(BETA_WAITLIST_FIELDS, "bw-sub-1", "2026-12-01T10:15:00Z", {
    "bw-name": "Chloe Martin",
    "bw-email": "chloe.martin@example.com",
    "bw-team-size": 12,
    "bw-use-case": "Customer feedback",
    "bw-notes": "Interested in webhooks.",
  }),
  buildSubmission(BETA_WAITLIST_FIELDS, "bw-sub-2", "2026-12-04T13:02:00Z", {
    "bw-name": "Daniel Okafor",
    "bw-email": "daniel.okafor@example.com",
    "bw-team-size": 3,
    "bw-use-case": "Lead capture",
  }),
  buildSubmission(BETA_WAITLIST_FIELDS, "bw-sub-3", "2026-12-09T09:47:00Z", {
    "bw-name": "Sofia Rossi",
    "bw-email": "sofia.rossi@example.com",
    "bw-team-size": 40,
    "bw-use-case": "Event registration",
    "bw-notes": "We run workshops monthly.",
  }),
  buildSubmission(BETA_WAITLIST_FIELDS, "bw-sub-4", "2026-12-14T17:25:00Z", {
    "bw-name": "Kenji Tanaka",
    "bw-email": "kenji.tanaka@example.com",
    "bw-use-case": "Internal requests",
  }),
];

/**
 * Canonical forms in lock and write order: slug order `beta-waitlist`, then `product-feedback-survey`
 * (SPEC section 7). Fields are sorted by `order`, submissions by ascending `seedKey`, so the final
 * fixture write is `pf-sub-6`.
 */
export const CANONICAL_FORMS: readonly SeedFormFixture[] = [
  {
    slug: "beta-waitlist",
    title: "Beta Waitlist",
    description: "Join the waitlist for early access to new Formline features.",
    thankYouMessage: "You are on the list. We will email you when your spot opens.",
    fields: BETA_WAITLIST_FIELDS,
    submissions: BETA_WAITLIST_SUBMISSIONS,
  },
  {
    slug: "product-feedback-survey",
    title: "Product Feedback Survey",
    description: "Tell us how Formline is working for you. It takes about two minutes.",
    thankYouMessage: "Thank you for your feedback. It helps us decide what to build next.",
    fields: PRODUCT_FEEDBACK_FIELDS,
    submissions: PRODUCT_FEEDBACK_SUBMISSIONS,
  },
];
