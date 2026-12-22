import { describe, expect, it } from "vitest";
import { SaveQueue, type SendResult } from "./save-queue";

function deferred(): { promise: Promise<SendResult>; resolve: (value: SendResult) => void } {
  let resolve: (value: SendResult) => void = () => undefined;
  const promise = new Promise<SendResult>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("SaveQueue", () => {
  it("never runs two saves at once and collapses requests made during a save into one follow-up", async () => {
    const gates = [deferred(), deferred(), deferred()];
    let started = 0;
    let concurrent = 0;
    let maxConcurrent = 0;
    const queue = new SaveQueue(async () => {
      const gate = gates[started];
      started += 1;
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      const result = await (gate?.promise ?? Promise.resolve<SendResult>("ok"));
      concurrent -= 1;
      return result;
    });

    const idle = queue.request();
    await Promise.resolve();
    await Promise.resolve();
    expect(started).toBe(1);
    expect(queue.inFlight).toBe(true);

    void queue.request();
    void queue.request();
    void queue.request();
    expect(started).toBe(1);

    gates[0]?.resolve("ok");
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toBe(2);
    gates[1]?.resolve("ok");
    await idle;

    expect(started).toBe(2);
    expect(maxConcurrent).toBe(1);
    expect(queue.inFlight).toBe(false);
  });

  it("runs again for a request made after it went idle", async () => {
    let sends = 0;
    const queue = new SaveQueue(() => {
      sends += 1;
      return Promise.resolve<SendResult>("ok");
    });
    await queue.request();
    await queue.request();
    expect(sends).toBe(2);
  });

  it("stops after a halt, ignores requests until resumed, and then works again", async () => {
    let sends = 0;
    let next: SendResult = "halt";
    const queue = new SaveQueue(() => {
      sends += 1;
      return Promise.resolve(next);
    });
    await queue.request();
    expect(sends).toBe(1);
    await queue.request();
    expect(sends).toBe(1);
    queue.resume();
    next = "ok";
    await queue.request();
    expect(sends).toBe(2);
  });

  it("drops a queued follow-up when the running save halts", async () => {
    const gate = deferred();
    let sends = 0;
    const queue = new SaveQueue(() => {
      sends += 1;
      return gate.promise;
    });
    const idle = queue.request();
    await Promise.resolve();
    await Promise.resolve();
    void queue.request();
    gate.resolve("halt");
    await idle;
    expect(sends).toBe(1);
  });

  it("recovers when the send callback throws", async () => {
    let calls = 0;
    const queue = new SaveQueue(() => {
      calls += 1;
      if (calls === 1) {
        throw new Error("boom");
      }
      return Promise.resolve<SendResult>("ok");
    });
    await expect(queue.request()).rejects.toThrow("boom");
    expect(queue.inFlight).toBe(false);
    await queue.request();
    expect(calls).toBe(2);
  });
});
