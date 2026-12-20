import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import { DEMO_EMAIL } from "../seed/fixtures.js";
import { requireTestDatabaseUrl } from "./test-database.js";

// Test-only support for the seed suites. Excluded from the production build (tsconfig.build.json).

export const SEED_TEST_APPLICATION_NAME = "formline-seed-test";
const SIDE_APPLICATION_NAME = "formline-seed-side";

/**
 * Prisma client whose connections default to REPEATABLE READ. A seed that does not choose
 * Read Committed itself fails its own in-transaction assertion on this client. There is no
 * test-side fallback. `\\ ` escapes the space inside the `options` string.
 */
export function createRepeatableReadClient(): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: requireTestDatabaseUrl(),
    options: "-c default_transaction_isolation=repeatable\\ read",
    application_name: SEED_TEST_APPLICATION_NAME,
  });
  return new PrismaClient({ adapter });
}

export function createSideClient(
  applicationName: string = SIDE_APPLICATION_NAME,
): pg.Client {
  return new pg.Client({
    connectionString: requireTestDatabaseUrl(),
    application_name: applicationName,
  });
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Polls pg_stat_activity until `waiters` seed-test connections are waiting on a lock at the same
 * time. Never a fixed sleep. With `waiters = 2` it proves two seed transactions are in flight
 * together and both blocked.
 */
export async function waitForSeedLockWait(
  side: pg.Client,
  waiters = 1,
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // Inside an open transaction PostgreSQL freezes pg_stat_activity at the first read. Without this
    // call a poll made before the seeds connect would keep seeing that old picture.
    await side.query("SELECT pg_stat_clear_snapshot()");
    const result = await side.query<{ waiting: string }>(
      `SELECT count(*) AS waiting FROM pg_stat_activity
        WHERE application_name = $1 AND wait_event_type = 'Lock'`,
      [SEED_TEST_APPLICATION_NAME],
    );
    if (Number(result.rows[0]?.waiting) >= waiters) {
      return;
    }
    await delay(25);
  }
  await side.query("SELECT pg_stat_clear_snapshot()");
  const activity = await side.query(
    `SELECT application_name, state, wait_event_type, wait_event, left(query, 80) AS query
       FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()`,
  );
  throw new Error(
    `Timed out waiting for ${waiters} seed connection(s) to block on a lock. Activity: ${JSON.stringify(activity.rows)}`,
  );
}

/** Message, meta, code and cause chain, so a PostgreSQL code is found however Prisma wraps it. */
export function errorDiagnostics(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 5 && current !== undefined && current !== null;
    depth += 1
  ) {
    if (current instanceof Error) {
      parts.push(current.name, current.message);
    } else {
      parts.push(String(current));
    }
    if (typeof current === "object") {
      try {
        parts.push(
          JSON.stringify(current, (_key, value: unknown) => {
            if (typeof value === "bigint") {
              return String(value);
            }
            return value instanceof Error
              ? { ...value, name: value.name, message: value.message }
              : value;
          }),
        );
      } catch {
        // Circular structures: the name and message above are still enough to match on.
      }
    }
    current = current instanceof Error ? current.cause : undefined;
  }
  return parts.join("\n");
}

/**
 * The PostgreSQL SQLSTATE of a failed raw query, read from the shape observed with Prisma 7.10.1
 * and @prisma/adapter-pg: `error.meta.driverAdapterError.cause.code`. Undefined for any other shape.
 */
export function postgresErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("meta" in error)) {
    return undefined;
  }
  const meta: unknown = error.meta;
  if (typeof meta !== "object" || meta === null || !("driverAdapterError" in meta)) {
    return undefined;
  }
  const adapterError: unknown = meta.driverAdapterError;
  if (typeof adapterError !== "object" || adapterError === null || !("cause" in adapterError)) {
    return undefined;
  }
  const cause: unknown = adapterError.cause;
  if (typeof cause !== "object" || cause === null || !("code" in cause)) {
    return undefined;
  }
  return typeof cause.code === "string" ? cause.code : undefined;
}

type JsonValue = unknown;

// Snapshots replace stored secrets with their md5 digest. Equality is still compared in full (a
// different hash gives a different digest), but a failed assertion never prints a hash or token.
const USER_ROW = `to_jsonb(u) || jsonb_build_object('passwordHash', md5(u."passwordHash"))`;
const SESSION_ROW = `to_jsonb(s) || jsonb_build_object('tokenHash', md5(s."tokenHash"))`;

/**
 * Everything the seed can touch for the demo user, as JSON in a stable order. Pass
 * `omitFormUpdatedAt: true` to compare content across seeds (seed rewrites `Form.updatedAt`).
 */
export async function demoSnapshot(
  side: pg.Client,
  options: { omitFormUpdatedAt?: boolean } = {},
): Promise<JsonValue> {
  const omit = options.omitFormUpdatedAt === true ? "updatedAt" : "";
  const result = await side.query<{ snapshot: JsonValue }>(
    `SELECT jsonb_build_object(
       'users', COALESCE((SELECT jsonb_agg(${USER_ROW} ORDER BY u."id") FROM "User" u WHERE u."email" = $1), '[]'::jsonb),
       'sessions', COALESCE((SELECT jsonb_agg(${SESSION_ROW} ORDER BY s."id") FROM "Session" s
                              JOIN "User" u ON u."id" = s."userId" WHERE u."email" = $1), '[]'::jsonb),
       'forms', COALESCE((SELECT jsonb_agg(to_jsonb(f) - $2::text ORDER BY f."id") FROM "Form" f
                           JOIN "User" u ON u."id" = f."userId" WHERE u."email" = $1), '[]'::jsonb),
       'fields', COALESCE((SELECT jsonb_agg(to_jsonb(ff) ORDER BY ff."id") FROM "FormField" ff
                            JOIN "Form" f ON f."id" = ff."formId" JOIN "User" u ON u."id" = f."userId"
                           WHERE u."email" = $1), '[]'::jsonb),
       'submissions', COALESCE((SELECT jsonb_agg(to_jsonb(sub) ORDER BY sub."id") FROM "Submission" sub
                                 JOIN "Form" f ON f."id" = sub."formId" JOIN "User" u ON u."id" = f."userId"
                                WHERE u."email" = $1), '[]'::jsonb)
     ) AS snapshot`,
    [DEMO_EMAIL, omit],
  );
  return result.rows[0]?.snapshot;
}

type RowTable =
  | "User"
  | "Session"
  | "Form"
  | "FormField"
  | "Submission"
  | "FormSlug";

/** Full rows by id, for "left untouched" comparisons. */
export async function rowsById(
  side: pg.Client,
  table: RowTable,
  ids: readonly string[],
): Promise<JsonValue> {
  const secret =
    table === "User"
      ? ` || jsonb_build_object('passwordHash', md5(t."passwordHash"))`
      : table === "Session"
        ? ` || jsonb_build_object('tokenHash', md5(t."tokenHash"))`
        : "";
  const result = await side.query<{ row: JsonValue }>(
    `SELECT to_jsonb(t)${secret} AS row FROM "${table}" t WHERE t."id" = ANY($1::uuid[]) ORDER BY t."id"`,
    [ids],
  );
  return result.rows.map((row) => row.row);
}

export async function deleteDemoUser(side: pg.Client): Promise<void> {
  await side.query(`DELETE FROM "User" WHERE "email" = $1`, [DEMO_EMAIL]);
}

export async function demoUserId(side: pg.Client): Promise<string> {
  const result = await side.query<{ id: string }>(
    `SELECT "id" FROM "User" WHERE "email" = $1`,
    [DEMO_EMAIL],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) {
    throw new Error("Demo user does not exist");
  }
  return id;
}

export async function demoPasswordHash(side: pg.Client): Promise<string> {
  const result = await side.query<{ passwordHash: string }>(
    `SELECT "passwordHash" FROM "User" WHERE "email" = $1`,
    [DEMO_EMAIL],
  );
  const hash = result.rows[0]?.passwordHash;
  if (hash === undefined) {
    throw new Error("Demo user does not exist");
  }
  return hash;
}

export async function setDemoPasswordHash(
  side: pg.Client,
  hash: string,
): Promise<void> {
  await side.query(`UPDATE "User" SET "passwordHash" = $2 WHERE "email" = $1`, [
    DEMO_EMAIL,
    hash,
  ]);
}

export async function insertUser(
  side: pg.Client,
  email: string,
  passwordHash: string,
): Promise<string> {
  const id = randomUUID();
  await side.query(
    `INSERT INTO "User" ("id", "email", "name", "passwordHash") VALUES ($1, $2, 'Test User', $3)`,
    [id, email, passwordHash],
  );
  return id;
}

export async function insertSession(
  side: pg.Client,
  userId: string,
): Promise<string> {
  const id = randomUUID();
  await side.query(
    `INSERT INTO "Session" ("id", "userId", "tokenHash", "lastSeenAt", "expiresAt")
     VALUES ($1, $2, $3, NOW(), NOW() + interval '1 day')`,
    [id, userId, `test-token-hash-${id}`],
  );
  return id;
}

// FormSlug rows can never be deleted (database trigger), so the tests reuse a small fixed pool of
// non-reserved slugs. A slug is free when no Form points at it, which is the case again after the
// demo user (and its forms) is deleted. The table therefore stops growing after the first run.
const EXTRA_SLUG_POOL = [
  "seed-test-extra-1",
  "seed-test-extra-2",
  "seed-test-extra-3",
  "seed-test-extra-4",
] as const;

async function freeExtraSlugId(side: pg.Client): Promise<string> {
  for (const slug of EXTRA_SLUG_POOL) {
    await side.query(
      `INSERT INTO "FormSlug" ("id", "slug", "reserved") VALUES ($1, $2, false) ON CONFLICT ("slug") DO NOTHING`,
      [randomUUID(), slug],
    );
  }
  const result = await side.query<{ id: string }>(
    `SELECT s."id" FROM "FormSlug" s
      WHERE s."slug" = ANY($1::text[])
        AND NOT EXISTS (SELECT 1 FROM "Form" f WHERE f."formSlugId" = s."id")
      ORDER BY s."slug" LIMIT 1`,
    [EXTRA_SLUG_POOL],
  );
  const id = result.rows[0]?.id;
  if (id === undefined) {
    throw new Error("No free test slug left in the pool; a test leaked forms");
  }
  return id;
}

/** A Form on a free pooled non-reserved slug. */
export async function insertExtraForm(
  side: pg.Client,
  userId: string,
  status: "DRAFT" | "PUBLISHED" = "DRAFT",
): Promise<string> {
  const slugId = await freeExtraSlugId(side);
  const formId = randomUUID();
  await side.query(
    `INSERT INTO "Form" ("id", "userId", "formSlugId", "title", "status", "thankYouMessage", "updatedAt")
     VALUES ($1, $2, $3, 'Extra form', $4::"FormStatus", 'Thanks', NOW())`,
    [formId, userId, slugId, status],
  );
  return formId;
}

export async function canonicalFormId(
  side: pg.Client,
  slug: string,
): Promise<string | undefined> {
  const result = await side.query<{ id: string }>(
    `SELECT f."id" FROM "Form" f JOIN "FormSlug" s ON s."id" = f."formSlugId" WHERE s."slug" = $1`,
    [slug],
  );
  return result.rows[0]?.id;
}

export async function slugRows(side: pg.Client): Promise<JsonValue> {
  const result = await side.query<{ row: JsonValue }>(
    `SELECT to_jsonb(s) AS row FROM "FormSlug" s WHERE s."reserved" ORDER BY s."slug"`,
  );
  return result.rows.map((row) => row.row);
}
