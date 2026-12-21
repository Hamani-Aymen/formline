import { randomUUID } from "node:crypto";
import type { Express } from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createPrismaClient } from "../db.js";
import { hashPassword } from "../password.js";
import { readTestEnv } from "../testing/test-database.js";
import {
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  SESSION_TOUCH_MS,
  SessionInvariantError,
  generateSessionToken,
  hashSessionToken,
  resolveSession,
  type SessionRow,
  type SessionState,
  type SessionStore,
} from "./session.js";
import { createPrismaSessionStore } from "./session.repository.js";

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const EMAIL_DOMAIN = "@session-test.example";
const NOW = new Date("2030-01-15T12:00:00.000Z");

function ago(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

async function seedSession(times: { lastSeenAt: Date; expiresAt: Date }): Promise<{ token: string; id: string; userId: string }> {
  const user = await prisma.user.create({
    data: {
      email: `user-${randomUUID()}${EMAIL_DOMAIN}`,
      name: "Session Test",
      passwordHash: await hashPassword("irrelevant password value"),
    },
  });
  const token = generateSessionToken();
  const session = await prisma.session.create({
    data: { userId: user.id, tokenHash: hashSessionToken(token), ...times },
  });
  return { token, id: session.id, userId: user.id };
}

function fresh(): { lastSeenAt: Date; expiresAt: Date } {
  return { lastSeenAt: ago(1000), expiresAt: new Date(NOW.getTime() + SESSION_ABSOLUTE_MS) };
}

beforeAll(async () => {
  await prisma.$connect();
});

afterEach(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: EMAIL_DOMAIN } } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("session tokens", () => {
  it("generates 32 random bytes as base64url and stores a SHA-256 hex digest", () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(generateSessionToken()).not.toBe(token);
    expect(hashSessionToken(token)).toMatch(/^[0-9a-f]{64}$/u);
  });
});

describe("resolveSession against PostgreSQL", () => {
  const store = createPrismaSessionStore(prisma);

  it("authenticates a fresh session without touching lastSeenAt", async () => {
    const { token, id } = await seedSession(fresh());
    const resolved = await resolveSession(store, hashSessionToken(token), NOW);
    expect(resolved?.sessionId).toBe(id);
    const row = await prisma.session.findUnique({ where: { id } });
    expect(row?.lastSeenAt).toEqual(ago(1000));
  });

  it("renews lastSeenAt only when it is older than five minutes", async () => {
    const { token, id } = await seedSession({ ...fresh(), lastSeenAt: ago(SESSION_TOUCH_MS + 1000) });
    expect(await resolveSession(store, hashSessionToken(token), NOW)).not.toBeNull();
    expect((await prisma.session.findUnique({ where: { id } }))?.lastSeenAt).toEqual(NOW);
  });

  it("deletes and rejects a session past its absolute expiry", async () => {
    const { token, id } = await seedSession({ lastSeenAt: ago(1000), expiresAt: ago(1) });
    expect(await resolveSession(store, hashSessionToken(token), NOW)).toBeNull();
    expect(await prisma.session.findUnique({ where: { id } })).toBeNull();
  });

  it("deletes and rejects a session idle for 24 hours", async () => {
    const { token, id } = await seedSession({
      lastSeenAt: ago(SESSION_IDLE_MS),
      expiresAt: new Date(NOW.getTime() + SESSION_ABSOLUTE_MS),
    });
    expect(await resolveSession(store, hashSessionToken(token), NOW)).toBeNull();
    expect(await prisma.session.findUnique({ where: { id } })).toBeNull();
  });

  it("returns null for an unknown token", async () => {
    expect(await resolveSession(store, hashSessionToken("unknown"), NOW)).toBeNull();
  });

  it("lets two concurrent requests renew the same stale session and both authenticate", async () => {
    const { token } = await seedSession({ ...fresh(), lastSeenAt: ago(SESSION_TOUCH_MS + 1000) });
    const hash = hashSessionToken(token);
    const results = await Promise.all([resolveSession(store, hash, NOW), resolveSession(store, hash, NOW)]);
    expect(results[0]).not.toBeNull();
    expect(results[1]).not.toBeNull();
  });
});

describe("resolveSession interleavings (wrapped store)", () => {
  const user = { id: "u1", email: "a@b.c", name: "A" };

  function row(state: SessionState): SessionRow {
    return { id: "s1", ...state, user };
  }

  function fakeStore(overrides: Partial<SessionStore>): SessionStore {
    return {
      findByTokenHash: () => Promise.resolve(null),
      findStateById: () => Promise.resolve(null),
      deleteIfExpired: () => Promise.resolve(0),
      renew: () => Promise.resolve(0),
      ...overrides,
    };
  }

  const stale: SessionState = { lastSeenAt: ago(SESSION_TOUCH_MS + 1000), expiresAt: new Date(NOW.getTime() + 1_000_000) };
  const expired: SessionState = { lastSeenAt: ago(1000), expiresAt: ago(1) };

  it("continues when a zero-row renewal finds the row renewed by a concurrent request", async () => {
    const store = fakeStore({
      findByTokenHash: () => Promise.resolve(row(stale)),
      renew: () => Promise.resolve(0),
      findStateById: () => Promise.resolve({ lastSeenAt: NOW, expiresAt: stale.expiresAt }),
    });
    expect(await resolveSession(store, "h", NOW)).toEqual({ sessionId: "s1", user });
  });

  it("answers 401 when a zero-row renewal finds the row deleted by a concurrent logout", async () => {
    const store = fakeStore({
      findByTokenHash: () => Promise.resolve(row(stale)),
      renew: () => Promise.resolve(0),
      findStateById: () => Promise.resolve(null),
    });
    expect(await resolveSession(store, "h", NOW)).toBeNull();
  });

  // Renewal only ever moves `lastSeenAt`. `expiresAt` is never extended, so the race that can
  // resolve in favour of the request is an idle-expiry race, never an absolute-expiry one.
  const idleExpired: SessionState = {
    lastSeenAt: ago(SESSION_IDLE_MS + 1000),
    expiresAt: new Date(NOW.getTime() + 1_000_000),
  };

  it("continues when a zero-row delete finds the idle-expired row renewed meanwhile", async () => {
    const store = fakeStore({
      findByTokenHash: () => Promise.resolve(row(idleExpired)),
      deleteIfExpired: () => Promise.resolve(0),
      findStateById: () => Promise.resolve({ lastSeenAt: NOW, expiresAt: idleExpired.expiresAt }),
    });
    expect(await resolveSession(store, "h", NOW)).toEqual({ sessionId: "s1", user });
  });

  it("continues when the renewing request's clock is ahead of this request's (lastSeenAt after now)", async () => {
    // Two requests with two timestamps: the other one ran 2 seconds later and wrote its own `now`.
    const store = fakeStore({
      findByTokenHash: () => Promise.resolve(row(idleExpired)),
      deleteIfExpired: () => Promise.resolve(0),
      findStateById: () =>
        Promise.resolve({ lastSeenAt: new Date(NOW.getTime() + 2000), expiresAt: idleExpired.expiresAt }),
    });
    expect(await resolveSession(store, "h", NOW)).toEqual({ sessionId: "s1", user });
  });


  it("treats a still-expired row after a zero-row delete as an internal error, never a 401", async () => {
    const store = fakeStore({
      findByTokenHash: () => Promise.resolve(row(expired)),
      deleteIfExpired: () => Promise.resolve(0),
      findStateById: () => Promise.resolve(expired),
    });
    await expect(resolveSession(store, "h", NOW)).rejects.toBeInstanceOf(SessionInvariantError);
  });
});

describe("expiry boundaries against PostgreSQL", () => {
  const store = createPrismaSessionStore(prisma);
  const future = new Date(NOW.getTime() + SESSION_ABSOLUTE_MS);

  async function lastSeenOf(id: string): Promise<Date | undefined> {
    return (await prisma.session.findUnique({ where: { id } }))?.lastSeenAt;
  }

  it("does not renew a session exactly five minutes old, and renews one a millisecond older", async () => {
    const exact = await seedSession({ lastSeenAt: ago(SESSION_TOUCH_MS), expiresAt: future });
    expect(await resolveSession(store, hashSessionToken(exact.token), NOW)).not.toBeNull();
    expect(await lastSeenOf(exact.id)).toEqual(ago(SESSION_TOUCH_MS));

    const older = await seedSession({ lastSeenAt: ago(SESSION_TOUCH_MS + 1), expiresAt: future });
    expect(await resolveSession(store, hashSessionToken(older.token), NOW)).not.toBeNull();
    expect(await lastSeenOf(older.id)).toEqual(NOW);
  });

  it("rejects a session idle for exactly 24 hours and keeps one a millisecond younger", async () => {
    const exact = await seedSession({ lastSeenAt: ago(SESSION_IDLE_MS), expiresAt: future });
    expect(await resolveSession(store, hashSessionToken(exact.token), NOW)).toBeNull();
    expect(await lastSeenOf(exact.id)).toBeUndefined();

    const younger = await seedSession({ lastSeenAt: ago(SESSION_IDLE_MS - 1), expiresAt: future });
    expect(await resolveSession(store, hashSessionToken(younger.token), NOW)).not.toBeNull();
    expect(await lastSeenOf(younger.id)).toEqual(NOW);
  });

  it("rejects a session whose absolute expiry is exactly now and keeps one a millisecond later", async () => {
    const exact = await seedSession({ lastSeenAt: ago(1000), expiresAt: NOW });
    expect(await resolveSession(store, hashSessionToken(exact.token), NOW)).toBeNull();
    expect(await lastSeenOf(exact.id)).toBeUndefined();

    const later = await seedSession({ lastSeenAt: ago(1000), expiresAt: new Date(NOW.getTime() + 1) });
    expect(await resolveSession(store, hashSessionToken(later.token), NOW)).not.toBeNull();
  });
});

describe("session expiry paths through the app (store wrapped to drive interleavings)", () => {
  const future = new Date(NOW.getTime() + SESSION_ABSOLUTE_MS);
  const idleExpiredSnapshot = ago(SESSION_IDLE_MS + 1000);

  function appWith(wrap?: (base: SessionStore) => SessionStore): Express {
    return createApp(prisma, env, {
      dummyHash: "unused-in-these-tests",
      now: () => NOW,
      ...(wrap === undefined ? {} : { wrapSessionStore: wrap }),
    });
  }

  function me(app: Express, token: string): request.Test {
    return request(app).get("/api/auth/me").set("Cookie", `formline_session=${token}`);
  }

  // The first read returns an idle-expired snapshot while the database row is already fresh.
  function staleFirstRead(base: SessionStore): SessionStore {
    return {
      ...base,
      findByTokenHash: async (hash) => {
        const found = await base.findByTokenHash(hash);
        return found === null ? null : { ...found, lastSeenAt: idleExpiredSnapshot };
      },
    };
  }

  async function exists(id: string): Promise<boolean> {
    return (await prisma.session.findUnique({ where: { id } })) !== null;
  }

  it("S11: a stale read of a renewed session still answers 200, keeps the row and sets no cookie", async () => {
    const { token, id } = await seedSession(fresh());
    const response = await me(appWith(staleFirstRead), token);
    expect(response.status).toBe(200);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(await exists(id)).toBe(true);
  });

  it("S11b: a row deleted between the read and the delete answers 401 without clearing the cookie", async () => {
    const { token, id } = await seedSession({ lastSeenAt: idleExpiredSnapshot, expiresAt: future });
    const app = appWith((base) => ({
      ...base,
      deleteIfExpired: async (sessionId, now) => {
        await prisma.session.delete({ where: { id: sessionId } });
        return base.deleteIfExpired(sessionId, now);
      },
    }));
    const response = await me(app, token);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(await exists(id)).toBe(false);
  });

  it("S11c: an absolutely expired session with a recent lastSeenAt is deleted and answers 401", async () => {
    const { token, id } = await seedSession({ lastSeenAt: ago(1000), expiresAt: ago(1) });
    const response = await me(appWith(), token);
    expect(response.status).toBe(401);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(await exists(id)).toBe(false);
  });

  it("S11d: a row renewed again after the re-read still answers 200", async () => {
    const { token, id } = await seedSession(fresh());
    const app = appWith((base) => {
      const stale = staleFirstRead(base);
      return {
        ...stale,
        findStateById: async (sessionId) => {
          const state = await base.findStateById(sessionId);
          await prisma.session.update({ where: { id: sessionId }, data: { lastSeenAt: NOW } });
          return state;
        },
      };
    });
    const response = await me(app, token);
    expect(response.status).toBe(200);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(await exists(id)).toBe(true);
  });

  it("S11d: a row deleted after the re-read saw it answers 200 once and 401 on the next request", async () => {
    const { token, id } = await seedSession(fresh());
    const app = appWith((base) => {
      const stale = staleFirstRead(base);
      return {
        ...stale,
        findStateById: async (sessionId) => {
          const state = await base.findStateById(sessionId);
          await prisma.session.delete({ where: { id: sessionId } });
          return state;
        },
      };
    });
    expect((await me(app, token)).status).toBe(200);
    expect(await exists(id)).toBe(false);
    expect((await me(appWith(), token)).status).toBe(401);
  });

  it("S11f(a): a row deleted before the renewal answers 401 without clearing the cookie", async () => {
    const { token, id } = await seedSession({ lastSeenAt: ago(10 * 60 * 1000), expiresAt: future });
    const app = appWith((base) => ({
      ...base,
      renew: async (sessionId, now) => {
        await prisma.session.delete({ where: { id: sessionId } });
        return base.renew(sessionId, now);
      },
    }));
    const response = await me(app, token);
    expect(response.status).toBe(401);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(await exists(id)).toBe(false);
  });

  it("S11f(b) and (c): a row renewed first, and renewed again after the re-read, still answers 200", async () => {
    const renewedElsewhere = ago(60 * 1000);
    const { token, id } = await seedSession({ lastSeenAt: ago(10 * 60 * 1000), expiresAt: future });
    const app = appWith((base) => ({
      ...base,
      renew: async (sessionId, now) => {
        await prisma.session.update({ where: { id: sessionId }, data: { lastSeenAt: renewedElsewhere } });
        return base.renew(sessionId, now);
      },
      findStateById: async (sessionId) => {
        const state = await base.findStateById(sessionId);
        await prisma.session.update({ where: { id: sessionId }, data: { lastSeenAt: NOW } });
        return state;
      },
    }));
    const response = await me(app, token);
    expect(response.status).toBe(200);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(await exists(id)).toBe(true);
  });

  it("S11e: a session invariant violation is a 500 envelope, never a 401, with no cookie", async () => {
    const { token } = await seedSession({ lastSeenAt: ago(1000), expiresAt: ago(1) });
    const app = appWith((base) => ({ ...base, deleteIfExpired: () => Promise.resolve(0) }));
    const response = await me(app, token);
    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe("INTERNAL_ERROR");
    expect(response.headers["set-cookie"]).toBeUndefined();
  });
});
