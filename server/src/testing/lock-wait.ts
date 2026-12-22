import type pg from "pg";
import { delay } from "./seed-harness.js";

/**
 * Waits until some other connection is blocked by `side` (pg_blocking_pids names its backend) and
 * its running statement contains `statementPart`. It fails after the timeout, so a test can never
 * go on to release the lock before the request it is about to test is really waiting for it.
 */
export async function waitUntilBlockedBy(side: pg.Client, statementPart: string, timeoutMs = 10_000): Promise<void> {
  const own = await side.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
  const pid = own.rows[0]?.pid;
  if (pid === undefined) {
    throw new Error("could not read the side connection's pid");
  }
  const deadline = Date.now() + timeoutMs;
  let seen: string[] = [];
  while (Date.now() < deadline) {
    // The side connection is inside a transaction, which would otherwise keep one cached picture of pg_stat_activity.
    await side.query("SELECT pg_stat_clear_snapshot()");
    const blocked = await side.query<{ query: string }>(`SELECT query FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))`, [pid]);
    seen = blocked.rows.map((row) => row.query);
    if (seen.some((query) => query.includes(statementPart))) {
      return;
    }
    await delay(25);
  }
  throw new Error(`no statement containing "${statementPart}" was blocked by the side connection; blocked: ${JSON.stringify(seen)}`);
}
