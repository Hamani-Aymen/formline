import { readEnv, type Env } from "../env.js";

export const TEST_DATABASE_NAME = "formline_test";

function databaseName(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Refusing to run tests: TEST_DATABASE_URL is not a valid URL.");
  }
  return decodeURIComponent(parsed.pathname.replace(/^\//u, ""));
}

/**
 * Tests write permanent rows (`FormSlug` rows can never be deleted), so they may only
 * run against a database named `formline_test`. There is no bypass flag.
 * Reset it with `prisma migrate reset` when it accumulates test data.
 */
export function requireTestDatabaseUrl(source: NodeJS.ProcessEnv = process.env): string {
  const url = source["TEST_DATABASE_URL"];
  if (url === undefined || url === "") {
    throw new Error(
      `Refusing to run tests: TEST_DATABASE_URL is not set. Point it at a database named "${TEST_DATABASE_NAME}".`,
    );
  }
  const name = databaseName(url);
  if (name !== TEST_DATABASE_NAME) {
    throw new Error(
      `Refusing to run tests: the database must be named "${TEST_DATABASE_NAME}", got "${name}".`,
    );
  }
  return url;
}

export function readTestEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return readEnv({
    ...source,
    DATABASE_URL: requireTestDatabaseUrl(source),
    NODE_ENV: "test",
  });
}
