import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client.js";

export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 24 * 60 * 60 * 1000;
export const SESSION_TOUCH_MS = 5 * 60 * 1000;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export interface SessionRow {
  id: string;
  lastSeenAt: Date;
  expiresAt: Date;
  user: SessionUser;
}

export interface SessionState {
  lastSeenAt: Date;
  expiresAt: Date;
}

// The seam of plan 8.2: tests wrap these functions to run a controlled action between any two
// steps of the algorithm, without sleeps. Production wires them to Prisma.
export interface SessionStore {
  findByTokenHash(tokenHash: string): Promise<SessionRow | null>;
  findStateById(id: string): Promise<SessionState | null>;
  /** State-based delete: removes the row only if it is expired at `now`. Returns the deleted count. */
  deleteIfExpired(id: string, now: Date): Promise<number>;
  /** State-based renewal: only a row older than 5 minutes and not expired at `now`. Returns the updated count. */
  renew(id: string, now: Date): Promise<number>;
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newSessionTimes(now: Date): { lastSeenAt: Date; expiresAt: Date } {
  return { lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS) };
}

export function createPrismaSessionStore(prisma: PrismaClient): SessionStore {
  return {
    async findByTokenHash(tokenHash) {
      const row = await prisma.session.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          lastSeenAt: true,
          expiresAt: true,
          user: { select: { id: true, email: true, name: true } },
        },
      });
      return row;
    },
    async findStateById(id) {
      return prisma.session.findUnique({ where: { id }, select: { lastSeenAt: true, expiresAt: true } });
    },
    async deleteIfExpired(id, now) {
      const result = await prisma.session.deleteMany({
        where: {
          id,
          OR: [{ expiresAt: { lte: now } }, { lastSeenAt: { lte: new Date(now.getTime() - SESSION_IDLE_MS) } }],
        },
      });
      return result.count;
    },
    async renew(id, now) {
      const result = await prisma.session.updateMany({
        where: {
          id,
          lastSeenAt: { lt: new Date(now.getTime() - SESSION_TOUCH_MS), gt: new Date(now.getTime() - SESSION_IDLE_MS) },
          expiresAt: { gt: now },
        },
        data: { lastSeenAt: now },
      });
      return result.count;
    },
  };
}

export function isExpiredAt(state: SessionState, now: Date): boolean {
  return now.getTime() >= state.expiresAt.getTime() || now.getTime() - state.lastSeenAt.getTime() >= SESSION_IDLE_MS;
}

export class SessionInvariantError extends Error {
  constructor() {
    super("session invariant violated");
    this.name = "SessionInvariantError";
  }
}

/**
 * Plan 8.2. One `now` per request. A zero-row delete or renewal never becomes a 401 by itself:
 * the request re-reads once, and continues if the row still exists (a concurrent request renewed it).
 * A row that is present and expired at `now` after a zero-row delete cannot happen under the stated
 * invariants; it is an internal error, never a 401.
 */
export async function resolveSession(
  store: SessionStore,
  tokenHash: string,
  now: Date,
): Promise<{ sessionId: string; user: SessionUser } | null> {
  const row = await store.findByTokenHash(tokenHash);
  if (row === null) {
    return null;
  }
  const authenticated = { sessionId: row.id, user: row.user };

  if (isExpiredAt(row, now)) {
    const deleted = await store.deleteIfExpired(row.id, now);
    if (deleted === 1) {
      return null;
    }
    return reread(store, row.id, now, authenticated);
  }

  if (now.getTime() - row.lastSeenAt.getTime() > SESSION_TOUCH_MS) {
    const renewed = await store.renew(row.id, now);
    if (renewed === 0) {
      return reread(store, row.id, now, authenticated);
    }
  }
  return authenticated;
}

async function reread<T>(store: SessionStore, id: string, now: Date, authenticated: T): Promise<T | null> {
  const current = await store.findStateById(id);
  if (current === null) {
    return null;
  }
  if (isExpiredAt(current, now)) {
    throw new SessionInvariantError();
  }
  return authenticated;
}
