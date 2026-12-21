import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { hashPassword, verifyPassword } from "../password.js";
import {
  createRepeatableReadClient,
  createSideClient,
  deleteDemoUser,
  demoSnapshot,
  demoPasswordHash,
  insertUser,
  postgresErrorCode,
  setDemoPasswordHash,
  slugRows,
  waitForSeedLockWait,
} from "../testing/seed-harness.js";
import { requireTestDatabaseUrl } from "../testing/test-database.js";
import { CANONICAL_FORMS, DEMO_EMAIL, DEMO_PASSWORD } from "./fixtures.js";
import { runSeed, type SeedOptions, type SeedResult } from "./run-seed.js";

const { DatabaseError } = pg;

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

let prisma: PrismaClient;
let secondPrisma: PrismaClient;
let holder: pg.Client;
let probe: pg.Client;

beforeAll(async () => {
  requireTestDatabaseUrl();
  prisma = createRepeatableReadClient();
  secondPrisma = createRepeatableReadClient();
  holder = createSideClient("formline-seed-holder");
  probe = createSideClient("formline-seed-probe");
  await holder.connect();
  await probe.connect();
});

afterAll(async () => {
  await prisma.$disconnect();
  await secondPrisma.$disconnect();
  await holder.end();
  await probe.end();
});

beforeEach(async () => {
  await deleteDemoUser(probe);
});

const startedSeeds: Promise<unknown>[] = [];

afterEach(async () => {
  // A failed test must not leave the holder inside a transaction holding locks. Rolling back
  // releases any seed still blocked, and every started seed is awaited so it cannot keep writing
  // while the next test resets the demo data.
  try {
    await holder.query("ROLLBACK");
  } finally {
    await Promise.allSettled(startedSeeds.splice(0));
  }
});

function startSeed(client: PrismaClient, options?: SeedOptions): { promise: Promise<SeedResult>; state: { settled: boolean } } {
  const state = { settled: false };
  const promise = runSeed(client, options).finally(() => {
    state.settled = true;
  });
  // The caller awaits `promise` later. This keeps an early rejection from being unhandled.
  promise.catch(() => undefined);
  startedSeeds.push(promise);
  return { promise, state };
}

async function holdSlug(slug: string): Promise<void> {
  await holder.query("BEGIN");
  await holder.query(`SELECT "id" FROM "FormSlug" WHERE "slug" = $1 FOR UPDATE`, [slug]);
}

async function release(): Promise<void> {
  await holder.query("COMMIT");
}

/** Tries a row lock with NOWAIT from a separate connection. Returns the PostgreSQL error code, if any. */
async function nowaitFailureCode(table: "FormSlug" | "User", column: "slug" | "email", value: string): Promise<string | undefined> {
  await probe.query("BEGIN");
  try {
    await probe.query(`SELECT "id" FROM "${table}" WHERE "${column}" = $1 FOR UPDATE NOWAIT`, [value]);
    return undefined;
  } catch (error) {
    if (error instanceof DatabaseError) {
      return error.code;
    }
    throw error;
  } finally {
    await probe.query("ROLLBACK");
  }
}

async function formContent(slug: string): Promise<unknown> {
  const result = await probe.query<{ content: unknown }>(
    `SELECT jsonb_build_object(
       'form', (SELECT to_jsonb(f) - 'updatedAt' FROM "Form" f JOIN "FormSlug" s ON s."id" = f."formSlugId" WHERE s."slug" = $1),
       'fields', COALESCE((SELECT jsonb_agg(to_jsonb(ff) ORDER BY ff."id") FROM "FormField" ff JOIN "Form" f ON f."id" = ff."formId"
                            JOIN "FormSlug" s ON s."id" = f."formSlugId" WHERE s."slug" = $1), '[]'::jsonb),
       'submissions', COALESCE((SELECT jsonb_agg(to_jsonb(sub) ORDER BY sub."id") FROM "Submission" sub JOIN "Form" f ON f."id" = sub."formId"
                                 JOIN "FormSlug" s ON s."id" = f."formSlugId" WHERE s."slug" = $1), '[]'::jsonb)
     ) AS content`,
    [slug],
  );
  return result.rows[0]?.content;
}

async function demoUserCount(): Promise<number> {
  const result = await probe.query<{ n: string }>(`SELECT count(*) AS n FROM "User" WHERE "email" = $1`, [DEMO_EMAIL]);
  return Number(result.rows[0]?.n);
}

describe("lock order, observed in PostgreSQL", () => {
  it("locks beta-waitlist before it waits on product-feedback-survey", async () => {
    await runSeed(prisma);
    await holdSlug("product-feedback-survey");
    const seed = startSeed(prisma);
    await waitForSeedLockWait(probe);

    expect(seed.state.settled).toBe(false);
    expect(await nowaitFailureCode("FormSlug", "slug", "beta-waitlist")).toBe("55P03");

    await release();
    await expect(seed.promise).resolves.toMatchObject({ attempts: 1 });
  });

  it("has not yet locked product-feedback-survey while it waits on beta-waitlist", async () => {
    await runSeed(prisma);
    await holdSlug("beta-waitlist");
    const seed = startSeed(prisma);
    await waitForSeedLockWait(probe);

    expect(seed.state.settled).toBe(false);
    expect(await nowaitFailureCode("FormSlug", "slug", "product-feedback-survey")).toBeUndefined();

    await release();
    await expect(seed.promise).resolves.toMatchObject({ attempts: 1 });
  });

  it("locks the demo user after both slugs and before the canonical forms", async () => {
    await runSeed(prisma);
    // Hold FOR SHARE on the beta-waitlist Form row, like an in-flight submission.
    await holder.query("BEGIN");
    await holder.query(
      `SELECT f."id" FROM "Form" f JOIN "FormSlug" s ON s."id" = f."formSlugId" WHERE s."slug" = 'beta-waitlist' FOR SHARE OF f`,
    );
    const seed = startSeed(prisma);
    await waitForSeedLockWait(probe);

    expect(seed.state.settled).toBe(false);
    // Seed is past the slug and user locks and waits on the Form row.
    expect(await nowaitFailureCode("FormSlug", "slug", "beta-waitlist")).toBe("55P03");
    expect(await nowaitFailureCode("FormSlug", "slug", "product-feedback-survey")).toBe("55P03");
    expect(await nowaitFailureCode("User", "email", DEMO_EMAIL)).toBe("55P03");

    await release();
    await expect(seed.promise).resolves.toMatchObject({ attempts: 1 });
  });
});

describe("row locks block the seed until released", () => {
  it("waits behind a FOR UPDATE on a reserved FormSlug row", async () => {
    await runSeed(prisma);
    await holdSlug("beta-waitlist");
    const seed = startSeed(prisma);
    await waitForSeedLockWait(probe);
    expect(seed.state.settled).toBe(false);
    await release();
    await expect(seed.promise).resolves.toMatchObject({ attempts: 1 });
  });

  it("waits behind FOR SHARE on an existing canonical Form row, as a submission would hold", async () => {
    await runSeed(prisma);
    await holder.query("BEGIN");
    await holder.query(
      `SELECT f."id" FROM "Form" f JOIN "FormSlug" s ON s."id" = f."formSlugId" WHERE s."slug" = 'product-feedback-survey' FOR SHARE OF f`,
    );
    const seed = startSeed(prisma);
    await waitForSeedLockWait(probe);
    expect(seed.state.settled).toBe(false);
    await release();
    await expect(seed.promise).resolves.toMatchObject({ attempts: 1 });
  });

  it("waits behind a FOR UPDATE on the demo User row, after the slug locks", async () => {
    await runSeed(prisma);
    await holder.query("BEGIN");
    await holder.query(`SELECT "id" FROM "User" WHERE "email" = $1 FOR UPDATE`, [DEMO_EMAIL]);
    const seed = startSeed(prisma);
    await waitForSeedLockWait(probe);

    expect(seed.state.settled).toBe(false);
    expect(await nowaitFailureCode("FormSlug", "slug", "beta-waitlist")).toBe("55P03");
    expect(await nowaitFailureCode("FormSlug", "slug", "product-feedback-survey")).toBe("55P03");

    await release();
    await expect(seed.promise).resolves.toMatchObject({ attempts: 1 });
  });
});

describe("lock timeout", () => {
  it("fails with 55P03 when blocked longer than lockTimeoutMs, and leaves the database unchanged", async () => {
    await runSeed(prisma);
    const before = await demoSnapshot(probe);
    await holdSlug("beta-waitlist");

    const failure = await runSeed(prisma, { lockTimeoutMs: 500 }).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(failure).toBeDefined();
    // Observed shape (Prisma 7.10.1 + adapter-pg): PrismaClientKnownRequestError P2010 whose
    // meta.driverAdapterError.cause.code is the PostgreSQL SQLSTATE.
    expect(postgresErrorCode(failure)).toBe("55P03");
    await release();
    expect(await demoSnapshot(probe)).toEqual(before);
  });
});

describe("stale state redo", () => {
  async function seedWhileHolderChanges(change: () => Promise<void>): Promise<SeedResult> {
    await holdSlug("beta-waitlist");
    const seed = startSeed(prisma);
    await waitForSeedLockWait(probe);
    await change();
    await release();
    return seed.promise;
  }

  it("redoes the check when the demo hash changed while waiting", async () => {
    await runSeed(prisma);
    const otherHash = await hashPassword("Some-other-password-1");

    const result = await seedWhileHolderChanges(async () => {
      await setDemoPasswordHash(holder, otherHash);
    });

    expect(result).toMatchObject({ attempts: 2, passwordReplaced: true, userCreated: false });
    await expect(verifyPassword(await demoPasswordHash(probe), DEMO_PASSWORD)).resolves.toBe(true);
  });

  it("redoes the check when the demo user was deleted while waiting", async () => {
    await runSeed(prisma);

    const result = await seedWhileHolderChanges(async () => {
      await holder.query(`DELETE FROM "User" WHERE "email" = $1`, [DEMO_EMAIL]);
    });

    expect(result).toMatchObject({ attempts: 2, userCreated: true });
    expect(await demoUserCount()).toBe(1);
    await expect(verifyPassword(await demoPasswordHash(probe), DEMO_PASSWORD)).resolves.toBe(true);
  });

  it("redoes the check when the demo user was created while waiting", async () => {
    const otherHash = await hashPassword("Some-other-password-2");

    const result = await seedWhileHolderChanges(async () => {
      await insertUser(holder, DEMO_EMAIL, otherHash);
    });

    expect(result).toMatchObject({ attempts: 2, userCreated: false, passwordReplaced: true });
    expect(await demoUserCount()).toBe(1);
    await expect(verifyPassword(await demoPasswordHash(probe), DEMO_PASSWORD)).resolves.toBe(true);
  });
});

describe("concurrent seeds", () => {
  /**
   * Holds the first reserved slug lock, starts both seeds, and waits until PostgreSQL shows two seed
   * connections blocked at the same time. Only then is the lock released, so the two seed
   * transactions provably overlapped and had to serialize.
   */
  async function runTwoOverlappingSeeds(): Promise<SeedResult[]> {
    await holdSlug("beta-waitlist");
    const first = startSeed(prisma);
    const second = startSeed(secondPrisma);
    await waitForSeedLockWait(probe, 2);
    expect(first.state.settled).toBe(false);
    expect(second.state.settled).toBe(false);
    await release();
    return Promise.all([first.promise, second.promise]);
  }

  it("concurrent first run: no demo user, both resolve, one demo user, one form per reserved slug", async () => {
    const results = await runTwoOverlappingSeeds();

    expect(results.filter((result) => result.userCreated)).toHaveLength(1);
    // Both read "no demo user" before the transaction. The one that waited then found the user
    // created by the other, rolled back and redid the check.
    expect(results.map((result) => result.attempts).sort()).toEqual([1, 2]);
    expect(await demoUserCount()).toBe(1);
    const forms = await probe.query<{ slug: string; n: string }>(
      `SELECT s."slug", count(f."id") AS n FROM "FormSlug" s LEFT JOIN "Form" f ON f."formSlugId" = s."id"
        WHERE s."reserved" GROUP BY s."slug" ORDER BY s."slug"`,
    );
    expect(forms.rows).toEqual([
      { slug: "beta-waitlist", n: "1" },
      { slug: "product-feedback-survey", n: "1" },
    ]);
  });

  it("concurrent recreate: one canonical form deleted, both seeds succeed, the form exists exactly once", async () => {
    await runSeed(prisma);
    const slugsBefore = await slugRows(probe);
    const intactBefore = await formContent("product-feedback-survey");
    await probe.query(
      `DELETE FROM "Form" WHERE "formSlugId" IN (SELECT "id" FROM "FormSlug" WHERE "slug" = 'beta-waitlist')`,
    );

    const results = await runTwoOverlappingSeeds();

    // The demo user already exists and conforms, so neither seed needs a stale-state redo.
    expect(results.map((result) => result.attempts)).toEqual([1, 1]);
    expect(await formContent("product-feedback-survey")).toEqual(intactBefore);
    expect(await slugRows(probe)).toEqual(slugsBefore);

    const beta = CANONICAL_FORMS.find((form) => form.slug === "beta-waitlist");
    const forms = await probe.query<{ n: string }>(
      `SELECT count(*) AS n FROM "Form" f JOIN "FormSlug" s ON s."id" = f."formSlugId" WHERE s."slug" = 'beta-waitlist'`,
    );
    expect(Number(forms.rows[0]?.n)).toBe(1);
    const fields = await probe.query<{ id: string }>(
      `SELECT ff."id" FROM "FormField" ff JOIN "Form" f ON f."id" = ff."formId" JOIN "FormSlug" s ON s."id" = f."formSlugId"
        WHERE s."slug" = 'beta-waitlist' ORDER BY ff."id"`,
    );
    expect(fields.rows.map((row) => row.id)).toEqual((beta?.fields.map((field) => field.id) ?? []).sort());
    const submissions = await probe.query<{ seedKey: string }>(
      `SELECT sub."seedKey" FROM "Submission" sub JOIN "Form" f ON f."id" = sub."formId" JOIN "FormSlug" s ON s."id" = f."formSlugId"
        WHERE s."slug" = 'beta-waitlist' ORDER BY sub."seedKey"`,
    );
    expect(submissions.rows.map((row) => row.seedKey)).toEqual(beta?.submissions.map((submission) => submission.seedKey));
  });
});
