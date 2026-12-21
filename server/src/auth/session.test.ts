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
  createPrismaSessionStore,
  generateSessionToken,
  hashSessionToken,
  resolveSession,
  type SessionRow,
  type SessionState,
  type SessionStore,
} from "./session.js";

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

  it("continues when a zero-row delete finds the expired-looking row renewed meanwhile", async () => {
    const store = fakeStore({
      findByTokenHash: () => Promise.resolve(row(expired)),
      deleteIfExpired: () => Promise.resolve(0),
      findStateById: () => Promise.resolve({ lastSeenAt: NOW, expiresAt: new Date(NOW.getTime() + 1000) }),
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

describe("session store wrapped through the app", () => {
  it("surfaces a session invariant violation as a 500 envelope", async () => {
    const wrapped: Express = createApp(prisma, env, {
      now: () => NOW,
      wrapSessionStore: (base) => ({
        ...base,
        deleteIfExpired: () => Promise.resolve(0),
      }),
    });
    const { token } = await seedSession({ lastSeenAt: ago(1000), expiresAt: ago(1) });
    const response = await request(wrapped).get("/api/auth/me").set("Cookie", `formline_session=${token}`);
    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe("INTERNAL_ERROR");
  });
});
