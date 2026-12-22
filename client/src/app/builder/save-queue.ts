/**
 * One save in flight at a time (plan P10). A second request while a save is running does not start
 * a second request: it asks for one more save when the running one finishes, and any number of
 * requests in the meantime collapse into that one. The send callback reads the newest state when
 * it starts, so the follow-up save carries every edit made in the meantime.
 *
 * Why only one: a new block is sent without an id. A second save sent before the first returned
 * would send that block without an id again, and the server would delete the first copy.
 */
export type SendResult = "ok" | "halt";

export class SaveQueue {
  private running: Promise<void> | null = null;
  private again = false;
  private halted = false;

  constructor(private readonly send: () => Promise<SendResult>) {}

  get inFlight(): boolean {
    return this.running !== null;
  }

  /** Asks for a save. Resolves when the queue is idle again (nothing running, nothing waiting). */
  request(): Promise<void> {
    if (this.halted) {
      return Promise.resolve();
    }
    if (this.running !== null) {
      this.again = true;
      return this.running;
    }
    this.running = this.drain();
    return this.running;
  }

  /** After a conflict or an error the queue stops until the owner of the editor resumes it. */
  resume(): void {
    this.halted = false;
  }

  private async drain(): Promise<void> {
    // Let `request` store this promise before anything can finish, even if `send` throws at once.
    await Promise.resolve();
    try {
      do {
        this.again = false;
        const result = await this.send();
        if (result === "halt") {
          this.halted = true;
          this.again = false;
        }
      } while (this.again && !this.halted);
    } finally {
      this.running = null;
    }
  }
}
