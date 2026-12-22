import type { PrismaClient } from "../../generated/prisma/client.js";
import { hashPassword, isLockedFormatHash, verifyPassword } from "../password.js";
import { DEMO_EMAIL, DEMO_PASSWORD } from "./fixtures.js";
import { seedTransaction, type DemoUserSnapshot } from "./seed-transaction.js";
import { withStaleRetry } from "./stale-retry.js";

export const DEFAULT_LOCK_TIMEOUT_MS = 25_000;
export const MAX_LOCK_TIMEOUT_MS = 2_147_483_647;
export const MAX_SEED_ATTEMPTS = 3;

// Prisma defaults (2 s wait, 5 s run) are shorter than a wait behind in-flight submissions
// that hold FOR SHARE on a form row (plan D6).
const TRANSACTION_MAX_WAIT_MS = 10_000;
const TRANSACTION_TIMEOUT_MS = 30_000;

export type SeedOptions = {
  /** Per lock acquisition, in milliseconds. Integer from 1 to 2_147_483_647 (0 would disable the timeout). */
  readonly lockTimeoutMs?: number;
};

export type SeedResult = {
  readonly userCreated: boolean;
  readonly passwordReplaced: boolean;
  readonly attempts: number;
};

function assertValidLockTimeout(value: number): void {
  if (!Number.isInteger(value) || value < 1 || value > MAX_LOCK_TIMEOUT_MS) {
    throw new RangeError(`lockTimeoutMs must be an integer from 1 to ${MAX_LOCK_TIMEOUT_MS}`);
  }
}

/**
 * Pre-transaction check. A stored hash is acceptable only when it has the locked Argon2id shape
 * and verifies the demo password. Nothing is caught: a throw from `verifyPassword` on a
 * locked-format value is unexpected and fails the seed loudly (plan 4.1).
 */
async function readDemoUserSnapshot(prisma: PrismaClient): Promise<DemoUserSnapshot> {
  const user = await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { passwordHash: true } });
  if (user === null) {
    return { exists: false, replacement: await hashPassword(DEMO_PASSWORD) };
  }

  const observedHash = user.passwordHash;
  const conforming = isLockedFormatHash(observedHash) && (await verifyPassword(observedHash, DEMO_PASSWORD));
  if (conforming) {
    return { exists: true, observedHash, conforming: true };
  }
  return { exists: true, observedHash, conforming: false, replacement: await hashPassword(DEMO_PASSWORD) };
}

/**
 * Idempotent demo seed. The client is a parameter, so tests run it against `formline_test`
 * and never read `DATABASE_URL`.
 */
export async function runSeed(prisma: PrismaClient, options: SeedOptions = {}): Promise<SeedResult> {
  const lockTimeoutMs = options.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
  assertValidLockTimeout(lockTimeoutMs);

  let attempts = 0;
  const outcome = await withStaleRetry(MAX_SEED_ATTEMPTS, async (attemptNumber) => {
    attempts = attemptNumber;
    const snapshot = await readDemoUserSnapshot(prisma);
    return prisma.$transaction((tx) => seedTransaction(tx, snapshot, lockTimeoutMs), {
      isolationLevel: "ReadCommitted",
      maxWait: TRANSACTION_MAX_WAIT_MS,
      timeout: TRANSACTION_TIMEOUT_MS,
    });
  });

  return { ...outcome, attempts };
}
