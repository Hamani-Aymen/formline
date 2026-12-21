import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "../db.js";
import { readTestEnv } from "../testing/test-database.js";
import {
  generateSessionToken,
  hashSessionToken,
  newSessionTimes,
} from "./session.js";
import { createPrismaSessionRepository } from "./session.repository.js";
import {
  createPrismaUserRepository,
  isUniqueViolation,
} from "./user.repository.js";

// The repositories talk to real PostgreSQL (`formline_test`): their value is the atomicity and
// the error classification, which a fake would only restate.

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const users = createPrismaUserRepository(prisma);
const sessions = createPrismaSessionRepository(prisma);
const EMAIL_DOMAIN = "@repositories-test.example";
const NOW = new Date("2030-01-15T12:00:00.000Z");

function uniqueEmail(): string {
  return `user-${randomUUID()}${EMAIL_DOMAIN}`;
}

function newUser(
  email: string,
  tokenHash: string,
): Parameters<typeof users.createWithSession>[0] {
  return {
    email,
    name: "Repo Test",
    passwordHash: "not-used",
    session: { tokenHash, ...newSessionTimes(NOW) },
  };
}

// The error a promise rejects with, or `undefined` if it resolved (which fails the assertions).
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

async function seedUser(): Promise<{ id: string; tokenHash: string }> {
  const tokenHash = hashSessionToken(generateSessionToken());
  const created = await prisma.user.create({
    data: {
      email: uniqueEmail(),
      name: "Repo Test",
      passwordHash: "not-used",
      sessions: { create: { tokenHash, ...newSessionTimes(NOW) } },
    },
  });
  return { id: created.id, tokenHash };
}

beforeAll(async () => {
  await prisma.$connect();
});

afterEach(async () => {
  await prisma.user.deleteMany({
    where: { email: { endsWith: EMAIL_DOMAIN } },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("session repository", () => {
  it("replaceForLogin creates the new session and removes the held one together", async () => {
    const { id, tokenHash: held } = await seedUser();
    const fresh = hashSessionToken(generateSessionToken());
    await sessions.replaceForLogin(
      { userId: id, tokenHash: fresh, ...newSessionTimes(NOW) },
      held,
    );
    expect(
      await prisma.session.findUnique({ where: { tokenHash: fresh } }),
    ).not.toBeNull();
    expect(
      await prisma.session.findUnique({ where: { tokenHash: held } }),
    ).toBeNull();
  });

  it("replaceForLogin rolls the delete of the held session back when the new session cannot be created", async () => {
    const { id, tokenHash: held } = await seedUser();
    const other = await seedUser();
    // The delete of the held session has already run when the insert fails on a colliding token
    // hash. Only the transaction brings the held session back.
    const failure = await rejectionOf(
      sessions.replaceForLogin(
        { userId: id, tokenHash: other.tokenHash, ...newSessionTimes(NOW) },
        held,
      ),
    );
    // It must be the unique violation of the insert, not some other failure.
    expect(isUniqueViolation(failure)).toBe(true);
    expect(
      await prisma.session.findUnique({ where: { tokenHash: held } }),
    ).not.toBeNull();
    expect(await prisma.session.count({ where: { userId: id } })).toBe(1);
  });

  it("replaceForLogin without a held session only creates", async () => {
    const { id } = await seedUser();
    const fresh = hashSessionToken(generateSessionToken());
    await sessions.replaceForLogin(
      { userId: id, tokenHash: fresh, ...newSessionTimes(NOW) },
      undefined,
    );
    expect(await prisma.session.count({ where: { userId: id } })).toBe(2);
  });

  it("deleteByTokenHash is idempotent", async () => {
    const { tokenHash } = await seedUser();
    await sessions.deleteByTokenHash(tokenHash);
    await sessions.deleteByTokenHash(tokenHash);
    expect(
      await prisma.session.findUnique({ where: { tokenHash } }),
    ).toBeNull();
  });
});

describe("user repository", () => {
  it("createWithSession creates the user and the session together", async () => {
    const email = uniqueEmail();
    const tokenHash = hashSessionToken(generateSessionToken());
    const result = await users.createWithSession(newUser(email, tokenHash));
    expect(result.kind).toBe("created");
    const stored = await prisma.user.findUnique({
      where: { email },
      include: { sessions: true },
    });
    expect(stored?.sessions.map((session) => session.tokenHash)).toEqual([
      tokenHash,
    ]);
  });

  it("createWithSession reports a taken email as email-taken", async () => {
    const email = uniqueEmail();
    await users.createWithSession(
      newUser(email, hashSessionToken(generateSessionToken())),
    );
    const again = await users.createWithSession(
      newUser(email, hashSessionToken(generateSessionToken())),
    );
    expect(again).toEqual({ kind: "email-taken" });
  });

  it("createWithSession does not report a colliding session token as a taken email (F9)", async () => {
    const existing = await seedUser();
    const email = uniqueEmail();
    const failure = await rejectionOf(
      users.createWithSession(newUser(email, existing.tokenHash)),
    );
    expect(isUniqueViolation(failure)).toBe(true);
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
  });
});
