/** The demo user changed between the pre-transaction check and the locked read. Retried by `withStaleRetry`. */
export class SeedStaleStateError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SeedStaleStateError";
  }
}

export type SeedIntegrityCode =
  | "CANONICAL_FORM_FOREIGN_OWNER"
  | "CANONICAL_FIELD_ON_WRONG_FORM"
  | "CANONICAL_SEEDKEY_UNEXPECTED_ID";

/** Canonical fixture data is corrupted in a way seed must not repair silently (plan D7). */
export class SeedIntegrityError extends Error {
  readonly code: SeedIntegrityCode;

  constructor(code: SeedIntegrityCode, message: string) {
    super(message);
    this.name = "SeedIntegrityError";
    this.code = code;
  }
}

/** The transaction did not get the isolation level or lock timeout the seed contract requires. */
export class SeedSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedSettingsError";
  }
}
