import { randomUUIDv7 } from "node:crypto";
import { Prisma } from "../../generated/prisma/client.js";
import {
  buildFieldsSnapshot,
  CANONICAL_FORMS,
  DEMO_EMAIL,
  DEMO_NAME,
  type SeedFieldFixture,
  type SeedFormFixture,
} from "./fixtures.js";
import {
  SeedIntegrityError,
  SeedSettingsError,
  SeedStaleStateError,
} from "./errors.js";

/** What the pre-transaction check saw. Hashing happens before the transaction, never inside it. */
export type DemoUserSnapshot =
  | { readonly exists: false; readonly replacement: string }
  | {
      readonly exists: true;
      readonly observedHash: string;
      readonly conforming: true;
    }
  | {
      readonly exists: true;
      readonly observedHash: string;
      readonly conforming: false;
      readonly replacement: string;
    };

export type SeedTransactionOutcome = {
  readonly userCreated: boolean;
  readonly passwordReplaced: boolean;
};

/** The client handed to an interactive transaction callback. */
export type Tx = Prisma.TransactionClient;

type ExistingForm = { readonly id: string; readonly userId: string };

type LockedForm = {
  readonly fixture: SeedFormFixture;
  readonly slugId: string;
  readonly existing: ExistingForm | undefined;
};

type StoredFieldRef = { readonly id: string; readonly formId: string };

function fieldData(field: SeedFieldFixture) {
  return {
    type: field.type,
    label: field.label,
    placeholder: field.placeholder,
    required: field.required,
    // No options means SQL NULL, not the JSON value null.
    options: field.options === null ? Prisma.DbNull : [...field.options],
    order: field.order,
    seedKey: field.seedKey,
  };
}

async function applyTransactionSettings(
  tx: Tx,
  lockTimeoutMs: number,
): Promise<void> {
  // The adapter has already sent BEGIN and SET TRANSACTION ISOLATION LEVEL READ COMMITTED.
  // set_config is a query, so it must come after that statement (plan section 3).
  await tx.$queryRaw`SELECT set_config('lock_timeout', ${`${lockTimeoutMs}ms`}, true)`;

  const rows = await tx.$queryRaw<
    { isolation: string; lockTimeout: string | null }[]
  >`
    SELECT current_setting('transaction_isolation') AS "isolation",
           (SELECT setting FROM pg_settings WHERE name = 'lock_timeout') AS "lockTimeout"`;
  const settings = rows[0];
  if (settings?.isolation !== "read committed") {
    throw new SeedSettingsError(
      "Seed transaction is not running at Read Committed isolation",
    );
  }
  if (settings.lockTimeout !== String(lockTimeoutMs)) {
    throw new SeedSettingsError(
      "Seed transaction lock_timeout does not match the requested value",
    );
  }
}

async function insertReservedSlugs(tx: Tx): Promise<void> {
  // Two statements in lock order, never an upsert, so concurrent first runs cannot deadlock.
  for (const fixture of CANONICAL_FORMS) {
    await tx.$executeRaw`
      INSERT INTO "FormSlug" ("id", "slug", "reserved")
      VALUES (${randomUUIDv7()}::uuid, ${fixture.slug}, true)
      ON CONFLICT ("slug") DO NOTHING`;
  }
}

async function lockReservedSlugs(tx: Tx): Promise<Map<string, string>> {
  const slugIds = new Map<string, string>();
  for (const fixture of CANONICAL_FORMS) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "FormSlug" WHERE "slug" = ${fixture.slug} FOR UPDATE`;
    const id = rows[0]?.id;
    if (id === undefined) {
      throw new Error(
        `Reserved FormSlug row "${fixture.slug}" is missing after insert`,
      );
    }
    slugIds.set(fixture.slug, id);
  }
  return slugIds;
}

async function lockDemoUser(
  tx: Tx,
  snapshot: DemoUserSnapshot,
): Promise<{
  userId: string;
  userCreated: boolean;
  passwordReplaced: boolean;
}> {
  const rows = await tx.$queryRaw<{ id: string; passwordHash: string }[]>`
    SELECT "id", "passwordHash" FROM "User" WHERE "email" = ${DEMO_EMAIL} FOR UPDATE`;
  const row = rows[0];

  if (!snapshot.exists) {
    if (row !== undefined) {
      throw new SeedStaleStateError(
        "The demo user was created after the pre-transaction check",
      );
    }
    const created = await tx.user.create({
      data: {
        email: DEMO_EMAIL,
        name: DEMO_NAME,
        passwordHash: snapshot.replacement,
      },
      select: { id: true },
    });
    return { userId: created.id, userCreated: true, passwordReplaced: false };
  }

  if (row === undefined) {
    throw new SeedStaleStateError(
      "The demo user was deleted after the pre-transaction check",
    );
  }
  if (row.passwordHash !== snapshot.observedHash) {
    throw new SeedStaleStateError(
      "The demo password hash changed after the pre-transaction check",
    );
  }
  if (snapshot.conforming) {
    return { userId: row.id, userCreated: false, passwordReplaced: false };
  }

  await tx.user.update({
    where: { id: row.id },
    data: { passwordHash: snapshot.replacement },
  });
  await tx.session.deleteMany({ where: { userId: row.id } });
  return { userId: row.id, userCreated: false, passwordReplaced: true };
}

async function lockCanonicalForms(
  tx: Tx,
  slugIds: ReadonlyMap<string, string>,
): Promise<LockedForm[]> {
  const locked: LockedForm[] = [];
  for (const fixture of CANONICAL_FORMS) {
    const slugId = slugIds.get(fixture.slug);
    if (slugId === undefined) {
      throw new Error(`Reserved FormSlug id for "${fixture.slug}" is missing`);
    }
    const rows = await tx.$queryRaw<ExistingForm[]>`
      SELECT "id", "userId" FROM "Form" WHERE "formSlugId" = ${slugId}::uuid FOR UPDATE`;
    locked.push({ fixture, slugId, existing: rows[0] });
  }
  return locked;
}

/** Fails loudly, never repairs (plan D7). Canonical identity of a field is the pair (formId, seedKey). */
async function assertCanonicalIntegrity(
  tx: Tx,
  demoUserId: string,
  lockedForms: readonly LockedForm[],
): Promise<Map<string, StoredFieldRef>> {
  const storedFixedFields = new Map<string, StoredFieldRef>();

  for (const { fixture, existing } of lockedForms) {
    if (existing !== undefined && existing.userId !== demoUserId) {
      throw new SeedIntegrityError(
        "CANONICAL_FORM_FOREIGN_OWNER",
        `Canonical form "${fixture.slug}" is owned by a user other than the demo user`,
      );
    }

    const fixedIds = fixture.fields.map((field) => field.id);
    const stored = await tx.formField.findMany({
      where: { id: { in: fixedIds } },
      select: { id: true, formId: true },
    });
    for (const ref of stored) {
      if (ref.formId !== existing?.id) {
        throw new SeedIntegrityError(
          "CANONICAL_FIELD_ON_WRONG_FORM",
          `Canonical field id ${ref.id} belongs to a different form than "${fixture.slug}"`,
        );
      }
      storedFixedFields.set(ref.id, ref);
    }

    if (existing !== undefined) {
      const byKey = await tx.formField.findMany({
        where: {
          formId: existing.id,
          seedKey: { in: fixture.fields.map((field) => field.seedKey) },
        },
        select: { id: true, seedKey: true },
      });
      for (const row of byKey) {
        const expected = fixture.fields.find(
          (field) => field.seedKey === row.seedKey,
        );
        if (expected?.id !== row.id) {
          throw new SeedIntegrityError(
            "CANONICAL_SEEDKEY_UNEXPECTED_ID",
            `A field on canonical form "${fixture.slug}" carries canonical seedKey "${row.seedKey}" with an unexpected id`,
          );
        }
      }
    }
  }

  return storedFixedFields;
}

async function restoreCanonicalForm(
  tx: Tx,
  demoUserId: string,
  locked: LockedForm,
  storedFixedFields: ReadonlyMap<string, StoredFieldRef>,
): Promise<void> {
  const { fixture, slugId, existing } = locked;

  const formData = {
    title: fixture.title,
    description: fixture.description,
    status: "PUBLISHED",
    thankYouMessage: fixture.thankYouMessage,
  } as const;
  const formId =
    existing === undefined
      ? (
          await tx.form.create({
            data: { ...formData, userId: demoUserId, formSlugId: slugId },
            select: { id: true },
          })
        ).id
      : (
          await tx.form.update({
            where: { id: existing.id },
            data: formData,
            select: { id: true },
          })
        ).id;

  for (const field of [...fixture.fields].sort((a, b) => a.order - b.order)) {
    if (storedFixedFields.has(field.id)) {
      // Locking the parent Form row does not lock its fields. Constraining the write to the
      // expected form means a field that moved after the integrity check is never updated.
      const updated = await tx.formField.updateMany({
        where: { id: field.id, formId },
        data: fieldData(field),
      });
      if (updated.count !== 1) {
        throw new SeedStaleStateError(
          `Canonical field ${field.seedKey} changed after the integrity check`,
        );
      }
    } else {
      await tx.formField.create({
        data: { id: field.id, formId, ...fieldData(field) },
      });
    }
  }

  const snapshot = buildFieldsSnapshot(fixture.fields);
  const storedSubmissions = await tx.submission.findMany({
    where: {
      formId,
      seedKey: {
        in: fixture.submissions.map((submission) => submission.seedKey),
      },
    },
    select: { id: true, seedKey: true },
  });
  const submissionIds = new Map(
    storedSubmissions.map((row) => [row.seedKey, row.id]),
  );

  // Plain code-unit order, not localeCompare: the last write (pf-sub-6) must not depend on the locale.
  for (const submission of [...fixture.submissions].sort((a, b) =>
    a.seedKey < b.seedKey ? -1 : a.seedKey > b.seedKey ? 1 : 0,
  )) {
    const data = {
      answers: submission.answers,
      fieldsSnapshot: snapshot,
      submittedAt: submission.submittedAt,
    };
    const storedId = submissionIds.get(submission.seedKey);
    if (storedId === undefined) {
      await tx.submission.create({
        data: { ...data, formId, seedKey: submission.seedKey },
      });
    } else {
      const updated = await tx.submission.updateMany({
        where: { id: storedId, formId },
        data,
      });
      if (updated.count !== 1) {
        throw new SeedStaleStateError(
          `Canonical submission ${submission.seedKey} changed after it was read`,
        );
      }
    }
  }
}

/**
 * Lock order: reserved FormSlug rows (beta-waitlist, product-feedback-survey), the demo User row,
 * then canonical Form rows in slug order. Nothing is deleted except the demo user's sessions when
 * the demo password hash is replaced.
 */
export async function seedTransaction(
  tx: Tx,
  snapshot: DemoUserSnapshot,
  lockTimeoutMs: number,
): Promise<SeedTransactionOutcome> {
  await applyTransactionSettings(tx, lockTimeoutMs);
  await insertReservedSlugs(tx);
  const slugIds = await lockReservedSlugs(tx);
  const user = await lockDemoUser(tx, snapshot);
  const lockedForms = await lockCanonicalForms(tx, slugIds);
  const storedFixedFields = await assertCanonicalIntegrity(
    tx,
    user.userId,
    lockedForms,
  );

  for (const locked of lockedForms) {
    await restoreCanonicalForm(tx, user.userId, locked, storedFixedFields);
  }

  return {
    userCreated: user.userCreated,
    passwordReplaced: user.passwordReplaced,
  };
}
