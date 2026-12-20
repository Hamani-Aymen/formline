import { randomUUID } from "node:crypto";
import * as argon2 from "argon2";
import type pg from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { createPrismaClient } from "../db.js";
import {
  hashPassword,
  isLockedFormatHash,
  verifyPassword,
} from "../password.js";
import {
  canonicalFormId,
  createRepeatableReadClient,
  createSideClient,
  deleteDemoUser,
  demoPasswordHash,
  demoSnapshot,
  demoUserId,
  insertExtraForm,
  insertSession,
  insertUser,
  rowsById,
  setDemoPasswordHash,
  slugRows,
} from "../testing/seed-harness.js";
import { requireTestDatabaseUrl } from "../testing/test-database.js";
import { SeedIntegrityError } from "./errors.js";
import { CANONICAL_FORMS, DEMO_PASSWORD } from "./fixtures.js";
import { runSeed } from "./run-seed.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const LOCKED_PREFIX = "$argon2id$v=19$m=19456,t=2,p=1";
const TOTAL_FIELDS = CANONICAL_FORMS.reduce(
  (sum, form) => sum + form.fields.length,
  0,
);
const TOTAL_SUBMISSIONS = CANONICAL_FORMS.reduce(
  (sum, form) => sum + form.submissions.length,
  0,
);

let prisma: PrismaClient;
let side: pg.Client;
const createdUserIds: string[] = [];

async function count(
  table: "User" | "Session" | "Form" | "FormField" | "Submission",
  where: string,
  params: unknown[],
): Promise<number> {
  const result = await side.query<{ n: string }>(
    `SELECT count(*) AS n FROM "${table}" ${where}`,
    params,
  );
  return Number(result.rows[0]?.n);
}

async function demoCounts(): Promise<{
  users: number;
  forms: number;
  fields: number;
  submissions: number;
}> {
  const result = await side.query<{
    users: string;
    forms: string;
    fields: string;
    submissions: string;
  }>(
    `SELECT
       (SELECT count(*) FROM "User" WHERE "email" = 'demo@formline.app') AS users,
       (SELECT count(*) FROM "Form" f JOIN "User" u ON u."id" = f."userId" WHERE u."email" = 'demo@formline.app') AS forms,
       (SELECT count(*) FROM "FormField" ff JOIN "Form" f ON f."id" = ff."formId" JOIN "User" u ON u."id" = f."userId"
         WHERE u."email" = 'demo@formline.app') AS fields,
       (SELECT count(*) FROM "Submission" s JOIN "Form" f ON f."id" = s."formId" JOIN "User" u ON u."id" = f."userId"
         WHERE u."email" = 'demo@formline.app') AS submissions`,
  );
  const row = result.rows[0];
  return {
    users: Number(row?.users),
    forms: Number(row?.forms),
    fields: Number(row?.fields),
    submissions: Number(row?.submissions),
  };
}

async function fieldIds(): Promise<string[]> {
  const result = await side.query<{ id: string }>(
    `SELECT ff."id" FROM "FormField" ff JOIN "Form" f ON f."id" = ff."formId" JOIN "User" u ON u."id" = f."userId"
      WHERE u."email" = 'demo@formline.app' ORDER BY ff."id"`,
  );
  return result.rows.map((row) => row.id);
}

async function otherUser(): Promise<string> {
  const id = await insertUser(
    side,
    `seed-other-${randomUUID()}@example.com`,
    "not-a-hash",
  );
  createdUserIds.push(id);
  return id;
}

beforeAll(async () => {
  requireTestDatabaseUrl();
  prisma = createRepeatableReadClient();
  side = createSideClient();
  await side.connect();
});

afterAll(async () => {
  await prisma.$disconnect();
  await side.end();
});

beforeEach(async () => {
  await deleteDemoUser(side);
});

afterEach(async () => {
  if (createdUserIds.length > 0) {
    await side.query(`DELETE FROM "User" WHERE "id" = ANY($1::uuid[])`, [
      createdUserIds.splice(0),
    ]);
  }
});

describe("seed idempotency", () => {
  it("creates the demo user, two published forms, 13 fixed-id fields and 10 submissions", async () => {
    const result = await runSeed(prisma);
    expect(result).toEqual({
      userCreated: true,
      passwordReplaced: false,
      attempts: 1,
    });
    expect(await demoCounts()).toEqual({
      users: 1,
      forms: 2,
      fields: TOTAL_FIELDS,
      submissions: TOTAL_SUBMISSIONS,
    });
    expect(await fieldIds()).toEqual(
      CANONICAL_FORMS.flatMap((form) =>
        form.fields.map((field) => field.id),
      ).sort(),
    );

    const statuses = await side.query<{ slug: string; status: string }>(
      `SELECT s."slug", f."status"::text AS status FROM "Form" f JOIN "FormSlug" s ON s."id" = f."formSlugId"
        JOIN "User" u ON u."id" = f."userId" WHERE u."email" = 'demo@formline.app' ORDER BY s."slug"`,
    );
    expect(statuses.rows).toEqual([
      { slug: "beta-waitlist", status: "PUBLISHED" },
      { slug: "product-feedback-survey", status: "PUBLISHED" },
    ]);
  });

  it("keeps both reserved FormSlug rows reserved and with the same ids across seeds", async () => {
    await runSeed(prisma);
    const before = await slugRows(side);
    expect(before).toHaveLength(2);
    await runSeed(prisma);
    expect(await slugRows(side)).toEqual(before);
  });

  it("seeding twice yields the same ids, row counts and content", async () => {
    await runSeed(prisma);
    const first = await demoSnapshot(side, { omitFormUpdatedAt: true });
    const firstCounts = await demoCounts();

    const second = await runSeed(prisma);
    expect(second).toEqual({
      userCreated: false,
      passwordReplaced: false,
      attempts: 1,
    });
    expect(await demoSnapshot(side, { omitFormUpdatedAt: true })).toEqual(
      first,
    );
    expect(await demoCounts()).toEqual(firstCounts);
  });

  it("stores canonical field ids and seedKeys, and restored submissions reference only those field ids", async () => {
    await runSeed(prisma);
    const result = await side.query<{ id: string; seedKey: string }>(
      `SELECT ff."id", ff."seedKey" FROM "FormField" ff JOIN "Form" f ON f."id" = ff."formId"
        JOIN "User" u ON u."id" = f."userId" WHERE u."email" = 'demo@formline.app'`,
    );
    const expected = new Map(
      CANONICAL_FORMS.flatMap((form) =>
        form.fields.map((field) => [field.id, field.seedKey] as const),
      ),
    );
    expect(new Map(result.rows.map((row) => [row.id, row.seedKey]))).toEqual(
      expected,
    );

    const answers = await side.query<{ keys: string[] }>(
      `SELECT array(SELECT jsonb_object_keys(s."answers")) AS keys FROM "Submission" s
         JOIN "Form" f ON f."id" = s."formId" JOIN "User" u ON u."id" = f."userId" WHERE u."email" = 'demo@formline.app'`,
    );
    for (const row of answers.rows) {
      for (const key of row.keys) {
        expect(expected.has(key)).toBe(true);
      }
    }
  });
});

describe("preservation and restoration", () => {
  it("leaves extra demo data and unrelated users identical", async () => {
    await runSeed(prisma);
    const userId = await demoUserId(side);
    const pfsId = await canonicalFormId(side, "product-feedback-survey");
    if (pfsId === undefined) {
      throw new Error("Canonical form missing after seed");
    }

    const extraFormId = await insertExtraForm(side, userId, "DRAFT");
    const extraFieldId = randomUUID();
    await side.query(
      `INSERT INTO "FormField" ("id", "formId", "type", "label", "required", "order", "seedKey")
       VALUES ($1, $2, 'SHORT_TEXT', 'Extra field', false, 99, NULL)`,
      [extraFieldId, pfsId],
    );
    const extraSubmissionId = randomUUID();
    await side.query(
      `INSERT INTO "Submission" ("id", "formId", "answers", "fieldsSnapshot", "seedKey") VALUES ($1, $2, '{}', '[]', NULL)`,
      [extraSubmissionId, pfsId],
    );
    const otherId = await otherUser();
    const otherFormId = await insertExtraForm(side, otherId, "PUBLISHED");
    const otherSessionId = await insertSession(side, otherId);

    const before = {
      extraForm: await rowsById(side, "Form", [extraFormId, otherFormId]),
      extraField: await rowsById(side, "FormField", [extraFieldId]),
      extraSubmission: await rowsById(side, "Submission", [extraSubmissionId]),
      otherUser: await rowsById(side, "User", [otherId]),
      otherSession: await rowsById(side, "Session", [otherSessionId]),
    };

    await runSeed(prisma);

    expect({
      extraForm: await rowsById(side, "Form", [extraFormId, otherFormId]),
      extraField: await rowsById(side, "FormField", [extraFieldId]),
      extraSubmission: await rowsById(side, "Submission", [extraSubmissionId]),
      otherUser: await rowsById(side, "User", [otherId]),
      otherSession: await rowsById(side, "Session", [otherSessionId]),
    }).toEqual(before);
  });

  it("restores a DRAFT canonical form to PUBLISHED", async () => {
    await runSeed(prisma);
    await side.query(
      `UPDATE "Form" SET "status" = 'DRAFT' WHERE "formSlugId" IN (SELECT "id" FROM "FormSlug" WHERE "slug" = 'beta-waitlist')`,
    );
    await runSeed(prisma);
    const result = await side.query<{ status: string }>(
      `SELECT f."status"::text AS status FROM "Form" f JOIN "FormSlug" s ON s."id" = f."formSlugId" WHERE s."slug" = 'beta-waitlist'`,
    );
    expect(result.rows).toEqual([{ status: "PUBLISHED" }]);
  });

  it("restores an edited canonical field and an edited canonical submission, keeping ids and seedKeys", async () => {
    await runSeed(prisma);
    const before = await demoSnapshot(side, { omitFormUpdatedAt: true });

    await side.query(
      `UPDATE "FormField" SET "label" = 'Edited label' WHERE "seedKey" = 'pf-rating'`,
    );
    await side.query(
      `UPDATE "Form" SET "title" = 'Edited title' WHERE "id" = (SELECT "formId" FROM "FormField" WHERE "seedKey" = 'pf-rating')`,
    );
    await side.query(
      `UPDATE "Submission" SET "answers" = '{"edited": true}', "fieldsSnapshot" = '[]', "submittedAt" = NOW()
        WHERE "seedKey" = 'pf-sub-1' AND "formId" = (SELECT "formId" FROM "FormField" WHERE "seedKey" = 'pf-rating')`,
    );
    expect(await demoSnapshot(side, { omitFormUpdatedAt: true })).not.toEqual(
      before,
    );

    await runSeed(prisma);
    expect(await demoSnapshot(side, { omitFormUpdatedAt: true })).toEqual(
      before,
    );
  });
});

describe("demo password and sessions", () => {
  it("keeps a correct locked-format hash and an existing demo session", async () => {
    await runSeed(prisma);
    const userId = await demoUserId(side);
    const sessionId = await insertSession(side, userId);
    const hashBefore = await demoPasswordHash(side);

    const result = await runSeed(prisma);

    expect(result.passwordReplaced).toBe(false);
    expect(await demoPasswordHash(side)).toBe(hashBefore);
    expect(await rowsById(side, "Session", [sessionId])).toHaveLength(1);
  });

  it("stores a locked-format hash that verifies the demo password", async () => {
    await runSeed(prisma);
    const hash = await demoPasswordHash(side);
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/u);
    expect(isLockedFormatHash(hash)).toBe(true);
    await expect(verifyPassword(hash, DEMO_PASSWORD)).resolves.toBe(true);
  });

  async function expectReplaced(storedHash: string): Promise<void> {
    await runSeed(prisma);
    const userId = await demoUserId(side);
    await insertSession(side, userId);
    await setDemoPasswordHash(side, storedHash);

    const result = await runSeed(prisma);

    expect(result.passwordReplaced).toBe(true);
    const replaced = await demoPasswordHash(side);
    expect(replaced).not.toBe(storedHash);
    expect(isLockedFormatHash(replaced)).toBe(true);
    await expect(verifyPassword(replaced, DEMO_PASSWORD)).resolves.toBe(true);
    expect(await count("Session", `WHERE "userId" = $1`, [userId])).toBe(0);
  }

  it("replaces a valid locked-format hash of a different password and deletes the sessions", async () => {
    await expectReplaced(await hashPassword("A-completely-different-password"));
  });

  it("replaces a hash of the correct password with other parameters (m=4096)", async () => {
    const stored = await argon2.hash(DEMO_PASSWORD, {
      type: argon2.argon2id,
      memoryCost: 4096,
      timeCost: 2,
      parallelism: 1,
    });
    await expect(argon2.verify(stored, DEMO_PASSWORD)).resolves.toBe(true);
    await expectReplaced(stored);
  });

  it("replaces a hash of the correct password with another variant (argon2i, argon2d)", async () => {
    const variants = [argon2.argon2i, argon2.argon2d] as const;
    for (const type of variants) {
      const stored = await argon2.hash(DEMO_PASSWORD, {
        type,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      });
      await expect(argon2.verify(stored, DEMO_PASSWORD)).resolves.toBe(true);
      await expectReplaced(stored);
      await deleteDemoUser(side);
    }
  });

  it("replaces every malformed stored hash without crashing, including values that make argon2.verify throw", async () => {
    const fresh = await hashPassword(DEMO_PASSWORD);
    const [, , , , salt = "", digest = ""] = fresh.split("$");
    const throwingOrFalse = [
      "",
      "not-a-hash",
      "$",
      "$argon2id$",
      "$argon2id$v=19$",
      `${LOCKED_PREFIX}$`,
      `${LOCKED_PREFIX}$${salt}`,
      `$argon2id$v=zz$m=19456,t=2,p=1$${salt}$${digest}`,
      `$argon2id$v=19$m=abc,t=2,p=1$${salt}$${digest}`,
      `$argon2id$v=19$m=0,t=0,p=0$${salt}$${digest}`,
      `$argon2x$v=19$m=19456,t=2,p=1$${salt}$${digest}`,
      "$2b$12$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234",
      `${LOCKED_PREFIX}$A$${digest}`,
      `${LOCKED_PREFIX}$${salt}$A`,
      `${LOCKED_PREFIX}$${salt.slice(0, 20)}$${digest}`,
      `${LOCKED_PREFIX}$${salt}AAAA$${digest}`,
      `${LOCKED_PREFIX}$${salt}$${digest.slice(0, 38)}`,
      `${LOCKED_PREFIX}$${salt}$${digest}${digest}A`,
      `${LOCKED_PREFIX}$${salt}$${"A".repeat(100_000)}`,
      `${LOCKED_PREFIX}$${salt.slice(0, 21)}B$${digest}`,
      `${LOCKED_PREFIX}$${salt}$${digest.slice(0, 42)}B`,
      `${LOCKED_PREFIX}$${salt}$${digest}=`,
      `${LOCKED_PREFIX}$${salt}$${digest.slice(0, 40)}-_`,
    ];
    for (const stored of throwingOrFalse) {
      expect(isLockedFormatHash(stored), stored.slice(0, 60)).toBe(false);
      await expectReplaced(stored);
      await deleteDemoUser(side);
    }
  });

  it("replaces a locked-format random value that is not a real hash through verifyPassword returning false", async () => {
    const stored = `${LOCKED_PREFIX}$${"A".repeat(21)}A$${"B".repeat(42)}A`;
    expect(isLockedFormatHash(stored)).toBe(true);
    await expectReplaced(stored);
  });
});

describe("transaction isolation harness", () => {
  it("proves the test client defaults to REPEATABLE READ (negative control)", async () => {
    const rows = await prisma.$queryRaw<
      { default_transaction_isolation: string }[]
    >`SHOW default_transaction_isolation`;
    expect(rows[0]?.default_transaction_isolation).toBe("repeatable read");
  });

  it("passes the seed's own Read Committed and lock_timeout assertions on that client", async () => {
    await expect(runSeed(prisma)).resolves.toMatchObject({ userCreated: true });
  });

  it("reports lock_timeout in milliseconds in pg_settings after set_config", async () => {
    await side.query("BEGIN");
    try {
      await side.query(`SELECT set_config('lock_timeout', '25000ms', true)`);
      const result = await side.query<{ setting: string; unit: string }>(
        `SELECT setting, unit FROM pg_settings WHERE name = 'lock_timeout'`,
      );
      console.info(
        `Observed pg_settings lock_timeout: ${JSON.stringify(result.rows[0])}`,
      );
      expect(result.rows).toEqual([{ setting: "25000", unit: "ms" }]);
    } finally {
      await side.query("ROLLBACK");
    }
  });
});

describe("runSeed options", () => {
  it("rejects invalid lockTimeoutMs before opening any transaction", async () => {
    // No connection is ever opened: validation happens first.
    const unused = createPrismaClient(requireTestDatabaseUrl());
    try {
      for (const value of [
        0,
        -1,
        1.5,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        2_147_483_648,
      ]) {
        await expect(
          runSeed(unused, { lockTimeoutMs: value }),
        ).rejects.toBeInstanceOf(RangeError);
      }
    } finally {
      await unused.$disconnect();
    }
  });
});

describe("canonical ownership integrity", () => {
  it("throws when a fixed canonical field id sits on a different form, and writes nothing", async () => {
    await runSeed(prisma);
    const userId = await demoUserId(side);
    const extraFormId = await insertExtraForm(side, userId);
    await side.query(
      `UPDATE "FormField" SET "formId" = $1 WHERE "seedKey" = 'pf-rating'`,
      [extraFormId],
    );
    const before = await demoSnapshot(side);

    const failure = await runSeed(prisma).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(failure).toBeInstanceOf(SeedIntegrityError);
    expect(
      failure instanceof SeedIntegrityError ? failure.code : undefined,
    ).toBe("CANONICAL_FIELD_ON_WRONG_FORM");
    expect(await demoSnapshot(side)).toEqual(before);
  });

  it("throws the dedicated error (not a unique violation) when a canonical seedKey carries an unexpected id, and writes nothing", async () => {
    await runSeed(prisma);
    await side.query(
      `UPDATE "FormField" SET "id" = $1 WHERE "seedKey" = 'pf-rating'`,
      [randomUUID()],
    );
    const before = await demoSnapshot(side);

    const failure = await runSeed(prisma).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(failure).toBeInstanceOf(SeedIntegrityError);
    expect(
      failure instanceof SeedIntegrityError ? failure.code : undefined,
    ).toBe("CANONICAL_SEEDKEY_UNEXPECTED_ID");
    expect(await demoSnapshot(side)).toEqual(before);
  });

  it("throws when a canonical form is owned by a non-demo user, and leaves that user's rows unchanged", async () => {
    await runSeed(prisma);
    const otherId = await otherUser();
    await side.query(
      `UPDATE "Form" SET "userId" = $1 WHERE "formSlugId" IN (SELECT "id" FROM "FormSlug" WHERE "slug" = 'beta-waitlist')`,
      [otherId],
    );
    const formId = await canonicalFormId(side, "beta-waitlist");
    if (formId === undefined) {
      throw new Error("Canonical form missing");
    }
    const before = {
      user: await rowsById(side, "User", [otherId]),
      form: await rowsById(side, "Form", [formId]),
      demo: await demoSnapshot(side),
    };

    const failure = await runSeed(prisma).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(failure).toBeInstanceOf(SeedIntegrityError);
    expect(
      failure instanceof SeedIntegrityError ? failure.code : undefined,
    ).toBe("CANONICAL_FORM_FOREIGN_OWNER");
    expect({
      user: await rowsById(side, "User", [otherId]),
      form: await rowsById(side, "Form", [formId]),
      demo: await demoSnapshot(side),
    }).toEqual(before);
  });
});
