import { describe, expect, it } from "vitest";
import { SeedStaleStateError } from "./errors.js";
import { withStaleRetry } from "./stale-retry.js";

describe("withStaleRetry", () => {
  it("returns the first result without retrying", async () => {
    const seen: number[] = [];
    const result = await withStaleRetry(3, (attempt) => {
      seen.push(attempt);
      return Promise.resolve("done");
    });
    expect(result).toBe("done");
    expect(seen).toEqual([1]);
  });

  it("succeeds on attempt 2 after one stale attempt", async () => {
    const seen: number[] = [];
    const result = await withStaleRetry(3, (attempt) => {
      seen.push(attempt);
      return attempt === 1 ? Promise.reject(new SeedStaleStateError("stale")) : Promise.resolve(attempt);
    });
    expect(result).toBe(2);
    expect(seen).toEqual([1, 2]);
  });

  it("throws after 3 stale attempts and keeps the last stale error as the cause", async () => {
    let calls = 0;
    const failure = await withStaleRetry(3, () => {
      calls += 1;
      return Promise.reject(new SeedStaleStateError(`stale ${calls}`));
    }).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(calls).toBe(3);
    expect(failure).toBeInstanceOf(SeedStaleStateError);
    expect(failure instanceof Error ? failure.cause : undefined).toBeInstanceOf(SeedStaleStateError);
  });

  it("does not retry other errors", async () => {
    let calls = 0;
    await expect(
      withStaleRetry(3, () => {
        calls += 1;
        return Promise.reject(new Error("boom"));
      }),
    ).rejects.toThrow("boom");
    expect(calls).toBe(1);
  });

  it("rejects an invalid attempt bound", async () => {
    for (const value of [0, -1, 1.5, Number.NaN]) {
      await expect(withStaleRetry(value, () => Promise.resolve(1))).rejects.toBeInstanceOf(RangeError);
    }
  });
});
