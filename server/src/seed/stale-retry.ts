import { SeedStaleStateError } from "./errors.js";

/**
 * Runs `attempt` up to `maxAttempts` times, retrying only on `SeedStaleStateError`.
 * Any other error propagates immediately.
 */
export async function withStaleRetry<T>(
  maxAttempts: number,
  attempt: (attemptNumber: number) => Promise<T>,
): Promise<T> {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError("maxAttempts must be an integer of at least 1");
  }

  let lastStale: SeedStaleStateError | undefined;
  for (let attemptNumber = 1; attemptNumber <= maxAttempts; attemptNumber += 1) {
    try {
      return await attempt(attemptNumber);
    } catch (error) {
      if (!(error instanceof SeedStaleStateError)) {
        throw error;
      }
      lastStale = error;
    }
  }

  throw new SeedStaleStateError(`Seed state was still changing after ${maxAttempts} attempts`, { cause: lastStale });
}
