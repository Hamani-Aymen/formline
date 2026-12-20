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

/** Polls pg_stat_activity until a seed-test connection waits on a lock. Never a fixed sleep. */
export async function waitForSeedLockWait(
  side: pg.Client,
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await side.query<{ waiting: string }>(
      `SELECT count(*) AS waiting FROM pg_stat_activity
        WHERE application_name = $1 AND wait_event_type = 'Lock'`,
      [SEED_TEST_APPLICATION_NAME],
    );
    if (Number(result.rows[0]?.waiting) > 0) {
      return;
    }
    await delay(25);
  }
  throw new Error("Timed out waiting for the seed to block on a lock");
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

type JsonValue = unknown;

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
       'users', COALESCE((SELECT jsonb_agg(to_jsonb(u) ORDER BY u."id") FROM "User" u WHERE u."email" = $1), '[]'::jsonb),
       'sessions', COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s."id") FROM "Session" s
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
  const result = await side.query<{ row: JsonValue }>(
    `SELECT to_jsonb(t) AS row FROM "${table}" t WHERE t."id" = ANY($1::uuid[]) ORDER BY t."id"`,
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

/** A non-reserved slug plus a Form on it. The slug row is permanent by design (database trigger). */
export async function insertExtraForm(
  side: pg.Client,
  userId: string,
  status: "DRAFT" | "PUBLISHED" = "DRAFT",
): Promise<string> {
  const slugId = randomUUID();
  const formId = randomUUID();
  await side.query(
    `INSERT INTO "FormSlug" ("id", "slug", "reserved") VALUES ($1, $2, false)`,
    [slugId, `seed-test-${slugId}`],
  );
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
