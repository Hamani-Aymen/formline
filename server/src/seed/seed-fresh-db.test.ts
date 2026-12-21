import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  createRepeatableReadClient,
  createSideClient,
  slugRows,
  waitForSeedLockWait,
} from "../testing/seed-harness.js";
import { requireTestDatabaseUrl } from "../testing/test-database.js";
import { DEMO_EMAIL } from "./fixtures.js";
import { runSeed, type SeedResult } from "./run-seed.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

// Opt-in: formline_test permanently holds the two FormSlug rows, so a first-ever seed can only be
// observed on an empty database. CI creates one per run. Without the flag Vitest reports this file
// as skipped, never as passed. This test never deletes or truncates anything.
const ENABLED = process.env["FORMLINE_FRESH_DB_TEST"] === "1";

const RESET_HINT = "run `npm run test:reset` first";

type SlugRow = { id: string; slug: string; reserved: boolean };

describe.skipIf(!ENABLED)("first-ever seed on a fresh database", () => {
  let side: pg.Client;

  async function reservedSlugs(): Promise<SlugRow[]> {
    const result = await side.query<SlugRow>(`SELECT "id", "slug", "reserved" FROM "FormSlug" ORDER BY "slug"`);
    return result.rows;
  }

  async function raceBlockedSeeds(first: PrismaClient, second: PrismaClient): Promise<SeedResult[]> {
    const runs: Promise<SeedResult>[] = [];
    const start = (client: PrismaClient): void => {
      const run = runSeed(client);
      // A rejection before the awaits below must not be reported as unhandled.
      run.catch(() => undefined);
      runs.push(run);
    };
    await side.query("BEGIN");
    try {
      await side.query(`LOCK TABLE "FormSlug" IN SHARE ROW EXCLUSIVE MODE`);
      start(first);
      start(second);
      await waitForSeedLockWait(side, 2);
      await side.query("COMMIT");
      return await Promise.all(runs);
    } finally {
      // After COMMIT this ROLLBACK is a harmless "no transaction in progress" warning. After an
      // early failure it releases the table lock. The seeds are awaited in a nested `finally`, so
      // they are settled before the clients are disconnected even if the ROLLBACK itself throws.
      // If the ROLLBACK throws while the test is already failing, the ROLLBACK error is the one
      // reported (it only fails if the connection is lost).
      try {
        await side.query("ROLLBACK");
      } finally {
        await Promise.allSettled(runs);
      }
    }
  }

  beforeAll(async () => {
    requireTestDatabaseUrl();
    side = createSideClient();
    await side.connect();

    const slugs = await side.query<{ n: string }>(`SELECT count(*) AS n FROM "FormSlug"`);
    if (Number(slugs.rows[0]?.n) !== 0) {
      throw new Error(`Precondition failed: FormSlug table is not empty (${RESET_HINT})`);
    }
    const users = await side.query<{ n: string }>(`SELECT count(*) AS n FROM "User" WHERE "email" = $1`, [DEMO_EMAIL]);
    if (Number(users.rows[0]?.n) !== 0) {
      throw new Error(`Precondition failed: the demo user already exists (${RESET_HINT})`);
    }
  });

  afterAll(async () => {
    await side.end();
  });

  it("creates both reserved slugs once, with UUIDv7 ids, and keeps them across later seeds", async () => {
    const first = createRepeatableReadClient();
    const second = createRepeatableReadClient();
    try {
      // The table is empty, so there is no row to lock. A table lock that conflicts with INSERT
      // blocks both seeds at their first statement. Once PostgreSQL shows two blocked seed
      // connections, releasing it makes the two first-ever seeds race for real.
      const results = await raceBlockedSeeds(first, second);
      expect(results.filter((result) => result.userCreated)).toHaveLength(1);
      // Both read "no demo user" first. The one that lost the race redid the check.
      expect(results.map((result) => result.attempts).sort()).toEqual([1, 2]);

      const created = await reservedSlugs();
      expect(created.map((row) => ({ slug: row.slug, reserved: row.reserved }))).toEqual([
        { slug: "beta-waitlist", reserved: true },
        { slug: "product-feedback-survey", reserved: true },
      ]);

      const versions = await side.query<{ id: string; version: string; variant: string }>(
        `SELECT "id", substr("id"::text, 15, 1) AS version, substr("id"::text, 20, 1) AS variant FROM "FormSlug"`,
      );
      expect(versions.rows).toHaveLength(2);
      for (const row of versions.rows) {
        expect(row.version, row.id).toBe("7");
        expect(["8", "9", "a", "b"], row.id).toContain(row.variant);
      }

      const idsAfterFirstSeeds = await slugRows(side);
      await runSeed(first);
      await runSeed(second);
      expect(await slugRows(side)).toEqual(idsAfterFirstSeeds);
      expect(await reservedSlugs()).toEqual(created);
    } finally {
      await first.$disconnect();
      await second.$disconnect();
    }
  });
});
