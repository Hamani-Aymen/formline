import { randomUUID } from "node:crypto";
import type { Express } from "express";
import request, { type Response as SuperResponse } from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createPrismaClient } from "../db.js";
import { createQueryLoggingClient } from "../testing/query-log.js";
import { createSideClient, delay } from "../testing/seed-harness.js";
import { readTestEnv } from "../testing/test-database.js";
import { SESSION_ABSOLUTE_MS, generateSessionToken, hashSessionToken } from "./session.js";

// Plan 13.2 test S12: the plan 8.2 argument needs PostgreSQL itself, so this suite uses two real
// connections and no test seam. The app runs against `formline_test` through a logging Prisma
// client. Connection B (a plain `pg` client) holds an uncommitted write while the request runs;
// an observer connection watches `pg_stat_activity` for the statement blocked on B's row lock,
// with a bounded poll instead of a sleep.
//
// Clock rule: every timestamp is a JavaScript `Date` computed from the app's own fixed clock,
// never SQL `now()`, with margins of minutes or hours, never seconds.

const env = readTestEnv();
const NOW = new Date("2030-01-15T12:00:00.000Z");
const EMAIL_DOMAIN = "@session-concurrency.example";
const MINUTE_MS = 60 * 1000;

const seedPrisma = createPrismaClient(env.DATABASE_URL);
const { prisma: appPrisma, statements } = createQueryLoggingClient(env.DATABASE_URL);
const app: Express = createApp(appPrisma, env, { dummyHash: "unused-in-these-tests", now: () => NOW });
const blocker = createSideClient("formline-s12-blocker");
const observer = createSideClient("formline-s12-observer");

function ago(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

const FUTURE = new Date(NOW.getTime() + SESSION_ABSOLUTE_MS);

async function seedSession(lastSeenAt: Date): Promise<{ token: string; id: string }> {
  const user = await seedPrisma.user.create({
    data: { email: `user-${randomUUID()}${EMAIL_DOMAIN}`, name: "S12", passwordHash: "not-used" },
  });
  const token = generateSessionToken();
  const session = await seedPrisma.session.create({
    data: { userId: user.id, tokenHash: hashSessionToken(token), lastSeenAt, expiresAt: FUTURE },
  });
  return { token, id: session.id };
}

/** Connection B: opens a transaction and writes a row, without committing. */
async function blockerUpdatesLastSeen(id: string, value: Date): Promise<void> {
  await blocker.query("BEGIN");
  // The ISO string is read as UTC, so the stored value is exactly `value` whatever the local zone is.
  await blocker.query(`UPDATE "Session" SET "lastSeenAt" = ($1::timestamptz AT TIME ZONE 'UTC') WHERE "id" = $2`, [
    value.toISOString(),
    id,
  ]);
}

async function blockerDeletes(id: string): Promise<void> {
  await blocker.query("BEGIN");
  await blocker.query(`DELETE FROM "Session" WHERE "id" = $1`, [id]);
}

/** Polls until a `DELETE` or `UPDATE` on "Session" is waiting on a lock, and returns its SQL text. */
async function waitForBlockedStatement(verb: "DELETE" | "UPDATE", timeoutMs = 15_000): Promise<string> {
  const pattern = verb === "DELETE" ? `DELETE FROM%"Session"%` : `UPDATE%"Session"%`;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // The statistics snapshot is cached per transaction; clear it so every poll is fresh.
    await observer.query("SELECT pg_stat_clear_snapshot()");
    const result = await observer.query<{ query: string }>(
      `SELECT query FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()
          AND wait_event_type = 'Lock' AND query ILIKE $1`,
      [pattern],
    );
    const query = result.rows[0]?.query;
    if (query !== undefined) {
      return query;
    }
    await delay(25);
  }
  throw new Error(`Timed out waiting for a ${verb} on "Session" to block on a row lock`);
}

function sendMe(token: string): Promise<SuperResponse> {
  // `.then` starts the request; the caller awaits the promise later.
  return request(app)
    .get("/api/auth/me")
    .set("Cookie", `formline_session=${token}`)
    .then((response) => response);
}

function statementsOf(verb: "DELETE" | "UPDATE"): string[] {
  const pattern = verb === "DELETE" ? /^\s*DELETE\s+FROM\s.*"Session"/iu : /^\s*UPDATE\s.*"Session"/iu;
  return statements.filter((statement) => pattern.test(statement));
}

async function lastSeenOf(id: string): Promise<Date | undefined> {
  return (await seedPrisma.session.findUnique({ where: { id } }))?.lastSeenAt;
}

beforeAll(async () => {
  await seedPrisma.$connect();
  await appPrisma.$connect();
  await blocker.connect();
  await observer.connect();
});

afterEach(async () => {
  // Always release B's locks first, whatever the test did, so nothing stays blocked.
  await blocker.query("ROLLBACK");
  await seedPrisma.user.deleteMany({ where: { email: { endsWith: EMAIL_DOMAIN } } });
});

afterAll(async () => {
  await blocker.end();
  await observer.end();
  await appPrisma.$disconnect();
  await seedPrisma.$disconnect();
});

describe("S12: session expiry races against real PostgreSQL", () => {
  it("premise: the app's own connection runs at read committed", async () => {
    const rows = await appPrisma.$queryRaw<{ transaction_isolation: string }[]>`SHOW transaction_isolation`;
    expect(rows[0]?.transaction_isolation).toBe("read committed");
  });

  it(
    "(a) and (d): renewal wins; the blocked DELETE is one statement carrying both expiry predicates",
    async () => {
      const { token, id } = await seedSession(ago(25 * 60 * MINUTE_MS));
      const renewedBy = ago(MINUTE_MS);
      await blockerUpdatesLastSeen(id, renewedBy);
      statements.length = 0;

      const inflight = sendMe(token);
      const blockedSql = await waitForBlockedStatement("DELETE");
      await blocker.query("COMMIT");
      const response = await inflight;

      expect(response.status).toBe(200);
      expect(response.headers["set-cookie"]).toBeUndefined();
      expect(await lastSeenOf(id)).toEqual(renewedBy);

      // (d) exactly one DELETE reached PostgreSQL, and it carries the predicates itself:
      // no select-then-delete by id.
      const deletes = statementsOf("DELETE");
      expect(deletes, deletes.join("\n")).toHaveLength(1);
      for (const sql of [deletes[0] ?? "", blockedSql]) {
        expect(sql).toContain('"expiresAt"');
        expect(sql).toContain('"lastSeenAt"');
      }
    },
    30_000,
  );

  it(
    "(b): deletion wins; the request answers 401 and the row is gone",
    async () => {
      const { token, id } = await seedSession(ago(25 * 60 * MINUTE_MS));
      await blockerDeletes(id);

      const inflight = sendMe(token);
      await waitForBlockedStatement("DELETE");
      await blocker.query("COMMIT");
      const response = await inflight;

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHENTICATED");
      expect(response.headers["set-cookie"]).toBeUndefined();
      expect(await lastSeenOf(id)).toBeUndefined();
    },
    30_000,
  );

  it(
    "(c) and (e): renewal path; the blocked UPDATE is one statement and never overwrites B's newer lastSeenAt",
    async () => {
      const { token, id } = await seedSession(ago(10 * MINUTE_MS));
      // Between 0 and 5 minutes old: cannot match the renewal predicate, differs from NOW.
      const newerLastSeen = ago(MINUTE_MS);
      await blockerUpdatesLastSeen(id, newerLastSeen);
      statements.length = 0;

      const inflight = sendMe(token);
      const blockedSql = await waitForBlockedStatement("UPDATE");
      await blocker.query("COMMIT");
      const response = await inflight;

      expect(response.status).toBe(200);
      expect(response.headers["set-cookie"]).toBeUndefined();
      // B's exact value survives: the renewal matched zero rows after PostgreSQL re-evaluated the WHERE.
      expect(await lastSeenOf(id)).toEqual(newerLastSeen);

      const updates = statementsOf("UPDATE");
      expect(updates, updates.join("\n")).toHaveLength(1);
      for (const sql of [updates[0] ?? "", blockedSql]) {
        expect(sql).toContain('"lastSeenAt"');
        expect(sql).toContain('"expiresAt"');
      }
      // Both lastSeenAt bounds are in the one statement (lower and upper), plus the expiry check.
      expect(blockedSql.match(/"lastSeenAt"/gu)?.length ?? 0).toBeGreaterThanOrEqual(3);
    },
    30_000,
  );
});
