import type pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { hashPassword } from "../password.js";
import {
  canonicalFormId,
  createRepeatableReadClient,
  createSideClient,
  deleteDemoUser,
  demoSnapshot,
  demoUserId,
  errorDiagnostics,
  insertExtraForm,
  insertSession,
  setDemoPasswordHash,
} from "../testing/seed-harness.js";
import { requireTestDatabaseUrl } from "../testing/test-database.js";
import { runSeed } from "./run-seed.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

// Names are unique to this test. The function and trigger are created inside each test, after the
// baseline seed and the pre-state changes, and dropped after it, so other tests never see them.
// Nothing of this exists in production code.
const INJECTION_NAME = "formline_test_inject_failure";
const INJECTION_MARKER = "formline_test_injected_failure";
const FINAL_SUBMISSION_KEY = "pf-sub-6";

let prisma: PrismaClient;
let side: pg.Client;

async function dropInjection(): Promise<void> {
  await side.query(`DROP TRIGGER IF EXISTS ${INJECTION_NAME} ON "Submission"`);
  await side.query(`DROP FUNCTION IF EXISTS ${INJECTION_NAME}()`);
}

async function createInjection(): Promise<void> {
  await dropInjection();
  await side.query(
    `CREATE FUNCTION ${INJECTION_NAME}() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN
       RAISE EXCEPTION '${INJECTION_MARKER} for seedKey %', NEW."seedKey";
     END;
     $$`,
  );
  // CREATE TRIGGER takes a strong lock on "Submission". This file never runs concurrently with others.
  await side.query(
    `CREATE TRIGGER ${INJECTION_NAME} BEFORE INSERT OR UPDATE ON "Submission"
       FOR EACH ROW WHEN (NEW."seedKey" = '${FINAL_SUBMISSION_KEY}') EXECUTE FUNCTION ${INJECTION_NAME}()`,
  );
}

beforeAll(async () => {
  requireTestDatabaseUrl();
  prisma = createRepeatableReadClient();
  side = createSideClient();
  await side.connect();
  await dropInjection();
});

afterAll(async () => {
  await dropInjection();
  await prisma.$disconnect();
  await side.end();
});

beforeEach(async () => {
  await deleteDemoUser(side);
});

afterEach(async () => {
  await dropInjection();
});

/** Pre-state that every seed write would change: the rollback has something to undo. */
async function modifyPreState(): Promise<void> {
  const userId = await demoUserId(side);
  await setDemoPasswordHash(side, await hashPassword("Some-other-password-3"));
  await insertSession(side, userId);
  await insertExtraForm(side, userId);
  await side.query(`UPDATE "FormField" SET "label" = 'Edited label' WHERE "seedKey" = 'pf-rating'`);
  await side.query(
    `UPDATE "Submission" SET "answers" = '{"edited": true}' WHERE "seedKey" = 'pf-sub-1'
       AND "formId" = (SELECT "formId" FROM "FormField" WHERE "seedKey" = 'pf-rating')`,
  );
  await side.query(
    `UPDATE "Form" SET "status" = 'DRAFT' WHERE "formSlugId" IN (SELECT "id" FROM "FormSlug" WHERE "slug" = 'product-feedback-survey')`,
  );
}

async function expectRollback(): Promise<void> {
  const before = await demoSnapshot(side);

  const failure = await runSeed(prisma).then(
    () => undefined,
    (caught: unknown) => caught,
  );

  expect(failure).toBeDefined();
  const text = errorDiagnostics(failure);
  // (1) the injected database error, (2) naming the final fixture write.
  expect(text).toContain(INJECTION_MARKER);
  expect(text).toContain(FINAL_SUBMISSION_KEY);
  // (3) every earlier write (hash update, session delete, fixtures) rolled back with it.
  expect(await demoSnapshot(side)).toEqual(before);
}

describe("seed rollback atomicity", () => {
  it("rolls everything back when the final submission write is an UPDATE (row exists)", async () => {
    await runSeed(prisma);
    await modifyPreState();
    const formId = await canonicalFormId(side, "product-feedback-survey");
    const existing = await side.query(`SELECT 1 FROM "Submission" WHERE "formId" = $1 AND "seedKey" = $2`, [
      formId,
      FINAL_SUBMISSION_KEY,
    ]);
    expect(existing.rowCount).toBe(1);

    await createInjection();
    await expectRollback();
  });

  it("rolls everything back when the final submission write is an INSERT (row deleted)", async () => {
    await runSeed(prisma);
    await modifyPreState();
    const formId = await canonicalFormId(side, "product-feedback-survey");
    await side.query(`DELETE FROM "Submission" WHERE "formId" = $1 AND "seedKey" = $2`, [formId, FINAL_SUBMISSION_KEY]);
    const existing = await side.query(`SELECT 1 FROM "Submission" WHERE "formId" = $1 AND "seedKey" = $2`, [
      formId,
      FINAL_SUBMISSION_KEY,
    ]);
    expect(existing.rowCount).toBe(0);

    await createInjection();
    await expectRollback();
  });
});
