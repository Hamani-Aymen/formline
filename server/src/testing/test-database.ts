import { readEnv, type Env } from "../env.js";

export const TEST_DATABASE_NAME = "formline_test";

const POSTGRES_PROTOCOLS: ReadonlySet<string> = new Set(["postgresql:", "postgres:"]);
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parseUrl(url: string): URL {
  try {
    return new URL(url);
  } catch {
    // Never echo the URL: it may contain credentials.
    throw new Error("Refusing to run tests: TEST_DATABASE_URL is not a valid URL.");
  }
}

/**
 * Tests write permanent rows (`FormSlug` rows can never be deleted), so they may only
 * run against a PostgreSQL database named `formline_test` on this machine (loopback host).
 * There is no bypass flag. `npm run test:reset` applies the same guard before it resets
 * the database. Errors never echo the URL.
 */
export function requireTestDatabaseUrl(source: NodeJS.ProcessEnv = process.env): string {
  const url = source["TEST_DATABASE_URL"];
  if (url === undefined || url === "") {
    throw new Error(
      `Refusing to run tests: TEST_DATABASE_URL is not set. Point it at a database named "${TEST_DATABASE_NAME}".`,
    );
  }
  const parsed = parseUrl(url);
  if (!POSTGRES_PROTOCOLS.has(parsed.protocol)) {
    throw new Error("Refusing to run tests: TEST_DATABASE_URL must be a postgresql:// URL.");
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error("Refusing to run tests: TEST_DATABASE_URL must point at a loopback host (localhost, 127.0.0.1 or [::1]).");
  }
  const name = decodeURIComponent(parsed.pathname.replace(/^\//u, ""));
  if (name !== TEST_DATABASE_NAME) {
    throw new Error(`Refusing to run tests: the database must be named "${TEST_DATABASE_NAME}", got "${name}".`);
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
