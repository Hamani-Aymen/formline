import { randomUUID } from "node:crypto";
import type { Express } from "express";
import request, { type Response as SuperResponse } from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp, type AppOptions } from "../app.js";
import { createPrismaClient } from "../db.js";
import { hashPassword } from "../password.js";
import { readTestEnv } from "../testing/test-database.js";
import { FIELD_ISSUE_CODES } from "./schemas.js";
import { hashSessionToken } from "./session.js";

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const EMAIL_DOMAIN = "@auth-test.example";
const PASSWORD = "correct horse battery staple 42";
const COOKIE = "formline_session";

let dummyHash = "";

function makeApp(options: Partial<AppOptions> = {}): Express {
  return createApp(prisma, env, { dummyHash, ...options });
}

function uniqueEmail(): string {
  return `user-${randomUUID()}${EMAIL_DOMAIN}`;
}

function post(app: Express, path: string, cookie?: string): request.Test {
  const test = request(app)
    .post(path)
    .set("Origin", env.CLIENT_ORIGIN)
    .set("X-Formline-Request", "1");
  return cookie === undefined ? test : test.set("Cookie", `${COOKIE}=${cookie}`);
}

function setCookies(response: SuperResponse): string[] {
  const header = response.headers["set-cookie"];
  return Array.isArray(header) ? header : [];
}

function sessionToken(response: SuperResponse): string {
  const line = setCookies(response).find((cookie) => cookie.startsWith(`${COOKIE}=`));
  if (line === undefined) {
    throw new Error("no session cookie was set");
  }
  const value = line.split(";")[0]?.slice(COOKIE.length + 1);
  if (value === undefined || value === "") {
    throw new Error("session cookie is empty");
  }
  return value;
}

async function createUser(email = uniqueEmail(), password = PASSWORD): Promise<{ id: string; email: string }> {
  return prisma.user.create({
    data: { email, name: "Test User", passwordHash: await hashPassword(password) },
    select: { id: true, email: true },
  });
}

async function register(app: Express, email: string, password = PASSWORD): Promise<SuperResponse> {
  return post(app, "/api/auth/register").send({ name: "Test User", email, password });
}

beforeAll(async () => {
  await prisma.$connect();
  dummyHash = await hashPassword(randomUUID());
});

afterEach(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: EMAIL_DOMAIN } } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/auth/register", () => {
  it("creates the user and a first session atomically and sets the cookie", async () => {
    const email = uniqueEmail();
    const response = await register(makeApp(), `  ${email.toUpperCase()}  `);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ user: { id: expect.any(String), email, name: "Test User" } });
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");

    const cookieLine = setCookies(response).find((line) => line.startsWith(`${COOKIE}=`)) ?? "";
    expect(cookieLine).toContain("HttpOnly");
    expect(cookieLine).toContain("SameSite=Lax");
    expect(cookieLine).toContain("Path=/");
    expect(cookieLine).toContain("Max-Age=604800");
    expect(cookieLine).not.toContain("Secure");
    expect(cookieLine).not.toContain("Domain");

    const user = await prisma.user.findUnique({ where: { email }, include: { sessions: true } });
    expect(user?.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(user?.sessions).toHaveLength(1);
    // Only the SHA-256 of the token is stored.
    expect(user?.sessions[0]?.tokenHash).toBe(hashSessionToken(sessionToken(response)));
  });

  it("returns 409 for a duplicate email without creating anything", async () => {
    const app = makeApp();
    const email = uniqueEmail();
    expect((await register(app, email)).status).toBe(201);
    const second = await register(app, email);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("EMAIL_ALREADY_REGISTERED");
    expect(setCookies(second)).toHaveLength(0);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });

  it("lets exactly one of two concurrent registrations win", async () => {
    const app = makeApp();
    const email = uniqueEmail();
    const results = await Promise.all([register(app, email), register(app, email)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
    expect(await prisma.session.count({ where: { user: { email } } })).toBe(1);
  });

  it("reserves the demo email", async () => {
    const response = await register(makeApp(), "demo@formline.app");
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("EMAIL_ALREADY_REGISTERED");
  });

  // The label is printed in the test title; the password itself never is.
  it.each([
    ["too short", "a1b2c3d4e5f6g7", "PASSWORD_TOO_SHORT"],
    ["too long", "q".repeat(129), "PASSWORD_TOO_LONG"],
    ["on the blocklist", "FormlineDemo2026!", "PASSWORD_COMMON"],
  ])("rejects a password that is %s", async (_label, password, code) => {
    const email = uniqueEmail();
    const response = await register(makeApp(), email, password);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");
    expect(response.body.error.details.fields).toEqual([{ path: "password", code }]);
    expect(JSON.stringify(response.body)).not.toContain(password);
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it.each([
    ["a NUL character", "Ada\u0000Lovelace"],
    ["a lone high surrogate", "Ada\uD83D"],
    ["a lone low surrogate", "\uDE00Ada"],
  ])("rejects a name with %s as FIELD_INVALID and creates nothing", async (_label, name) => {
    const email = uniqueEmail();
    const response = await post(makeApp(), "/api/auth/register").send({ name, email, password: PASSWORD });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");
    expect(response.body.error.details.fields).toEqual([{ path: "name", code: "FIELD_INVALID" }]);
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it("stores a name with an emoji (a valid surrogate pair) unchanged", async () => {
    const email = uniqueEmail();
    const response = await post(makeApp(), "/api/auth/register").send({ name: "Ada 😀", email, password: PASSWORD });
    expect(response.status).toBe(201);
    expect(response.body.user.name).toBe("Ada 😀");
    expect((await prisma.user.findUnique({ where: { email } }))?.name).toBe("Ada 😀");
  });

  it("returns VALIDATION_FAILED field issues without echoing values", async () => {
    const response = await post(makeApp(), "/api/auth/register").send({ name: "", email: "not-an-email", password: PASSWORD });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");
    const fields = response.body.error.details.fields as { path: string; code: string }[];
    expect(fields.map((f) => f.path).sort()).toEqual(["email", "name"]);
    // Codes are Formline's own, never Zod's internal issue names.
    for (const field of fields) {
      expect(FIELD_ISSUE_CODES).toContain(field.code);
    }
    expect(JSON.stringify(response.body)).not.toContain("not-an-email");
  });
});

describe("POST /api/auth/login", () => {
  it("logs in, creates a new session and sets the cookie", async () => {
    const user = await createUser();
    const response = await post(makeApp(), "/api/auth/login").send({ email: user.email, password: PASSWORD });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ user: { id: user.id, email: user.email, name: "Test User" } });
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(1);
    expect(sessionToken(response)).not.toBe("");
  });

  it("deletes the session the browser already held", async () => {
    const app = makeApp();
    const email = uniqueEmail();
    const first = await register(app, email);
    const oldToken = sessionToken(first);
    const response = await post(app, "/api/auth/login", oldToken).send({ email, password: PASSWORD });
    expect(response.status).toBe(200);
    expect(sessionToken(response)).not.toBe(oldToken);
    expect(await prisma.session.count({ where: { tokenHash: hashSessionToken(oldToken) } })).toBe(0);
    expect(await prisma.session.count({ where: { user: { email } } })).toBe(1);
  });

  it("answers wrong password and unknown email with identical 401 bodies and headers", async () => {
    const user = await createUser();
    const app = makeApp();
    const wrong = await post(app, "/api/auth/login").send({ email: user.email, password: "wrong password value 1" });
    const unknown = await post(app, "/api/auth/login").send({ email: uniqueEmail(), password: "wrong password value 1" });

    for (const response of [wrong, unknown]) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("INVALID_CREDENTIALS");
      expect(setCookies(response)).toHaveLength(0);
      expect(response.headers["www-authenticate"]).toBeUndefined();
    }
    expect(wrong.text).toBe(unknown.text);
    expect(wrong.headers["content-length"]).toBe(unknown.headers["content-length"]);
    expect(wrong.headers["content-type"]).toBe(unknown.headers["content-type"]);
  });

  it("treats a stored hash that cannot be verified as a generic 401, not a 500", async () => {
    const email = uniqueEmail();
    await prisma.user.create({ data: { email, name: "Broken Hash", passwordHash: "not-a-valid-hash" } });
    const response = await post(makeApp(), "/api/auth/login").send({ email, password: PASSWORD });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("applies only a maximum length to login passwords", async () => {
    const user = await createUser();
    const short = await post(makeApp(), "/api/auth/login").send({ email: user.email, password: "x" });
    expect(short.status).toBe(401);
    const long = await post(makeApp(), "/api/auth/login").send({ email: user.email, password: "x".repeat(129) });
    expect(long.status).toBe(400);
    expect(long.body.error.code).toBe("VALIDATION_FAILED");
    const empty = await post(makeApp(), "/api/auth/login").send({ email: user.email, password: "" });
    expect(empty.status).toBe(400);
  });
});

describe("GET /api/auth/me and POST /api/auth/logout", () => {
  it("returns the user for a valid session and 401 without one", async () => {
    const app = makeApp();
    const email = uniqueEmail();
    const token = sessionToken(await register(app, email));

    const me = await request(app).get("/api/auth/me").set("Cookie", `${COOKIE}=${token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
    expect(me.headers["cache-control"]).toBe("no-store");

    const anonymous = await request(app).get("/api/auth/me");
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe("UNAUTHENTICATED");
    // requireAuth never clears the cookie (D22).
    expect(setCookies(anonymous)).toHaveLength(0);

    const bogus = await request(app).get("/api/auth/me").set("Cookie", `${COOKIE}=not-a-real-token`);
    expect(bogus.status).toBe(401);
    expect(setCookies(bogus)).toHaveLength(0);
  });

  it("logs out: deletes the session, clears the cookie, answers 204", async () => {
    const app = makeApp();
    const token = sessionToken(await register(app, uniqueEmail()));
    const response = await post(app, "/api/auth/logout", token);
    expect(response.status).toBe(204);
    expect(setCookies(response).some((c) => c.startsWith(`${COOKIE}=;`))).toBe(true);
    expect(await prisma.session.count({ where: { tokenHash: hashSessionToken(token) } })).toBe(0);

    const me = await request(app).get("/api/auth/me").set("Cookie", `${COOKIE}=${token}`);
    expect(me.status).toBe(401);
  });

  it("logs out without a valid session as 204 and still clears the cookie", async () => {
    const response = await post(makeApp(), "/api/auth/logout", "unknown-token");
    expect(response.status).toBe(204);
    expect(setCookies(response).some((c) => c.startsWith(`${COOKIE}=;`))).toBe(true);
  });
});

describe("request guards and error envelope", () => {
  it("rejects state-changing requests with a missing or foreign Origin", async () => {
    const app = makeApp();
    const body = { email: uniqueEmail(), password: PASSWORD };
    const missing = await request(app).post("/api/auth/login").set("X-Formline-Request", "1").send(body);
    expect(missing.status).toBe(403);
    expect(missing.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
    const foreign = await request(app)
      .post("/api/auth/login")
      .set("Origin", "https://evil.example")
      .set("X-Formline-Request", "1")
      .send(body);
    expect(foreign.status).toBe(403);
    expect(foreign.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
  });

  it("rejects state-changing requests without the client header", async () => {
    const response = await request(makeApp())
      .post("/api/auth/login")
      .set("Origin", env.CLIENT_ORIGIN)
      .send({ email: uniqueEmail(), password: PASSWORD });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("CLIENT_HEADER_REQUIRED");
  });

  it("maps parser failures to the envelope and never leaks the request id into the body", async () => {
    const app = makeApp();
    const malformed = await post(app, "/api/auth/login").set("Content-Type", "application/json").send("{ nope");
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe("BAD_REQUEST");

    const huge = await post(app, "/api/auth/login")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ filler: "x".repeat(101 * 1024) }));
    expect(huge.status).toBe(413);
    expect(huge.body.error.code).toBe("PAYLOAD_TOO_LARGE");

    const charset = await post(app, "/api/auth/login")
      .set("Content-Type", "application/json; charset=x-not-a-charset")
      .send("{}");
    expect(charset.status).toBe(415);
    expect(charset.body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");

    for (const response of [malformed, huge, charset]) {
      const id = response.headers["x-request-id"];
      expect(typeof id).toBe("string");
      expect(response.text).not.toContain(String(id));
    }
  });

  it("ignores a client supplied request id", async () => {
    const response = await request(makeApp()).get("/api/health").set("X-Request-Id", "client-chosen");
    expect(response.headers["x-request-id"]).not.toBe("client-chosen");
  });

  it("answers unknown /api paths with a JSON 404 and sets no-store", async () => {
    const response = await request(makeApp()).get("/api/does-not-exist");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
    expect(response.headers["cache-control"]).toBe("no-store");
  });
});

describe("rate limits", () => {
  it("limits login attempts per IP and answers 429 with Retry-After", async () => {
    const app = makeApp({ rateLimits: { loginIpLimit: 2, loginPairLimit: 50 } });
    const attempt = (): request.Test =>
      post(app, "/api/auth/login").send({ email: uniqueEmail(), password: "some password value" });
    expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(401);
    const limited = await attempt();
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("RATE_LIMITED");
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("limits failed logins per IP and email pair, and a success does not count", async () => {
    const user = await createUser();
    const app = makeApp({ rateLimits: { loginIpLimit: 50, loginPairLimit: 2 } });
    const wrong = (): request.Test => post(app, "/api/auth/login").send({ email: user.email, password: "wrong password 1" });
    expect((await post(app, "/api/auth/login").send({ email: user.email, password: PASSWORD })).status).toBe(200);
    expect((await wrong()).status).toBe(401);
    expect((await wrong()).status).toBe(401);
    expect((await wrong()).status).toBe(429);
    // A different email from the same IP is not blocked by the pair limiter.
    const other = await post(app, "/api/auth/login").send({ email: uniqueEmail(), password: "wrong password 1" });
    expect(other.status).toBe(401);
  });

  it("does not count successful logins against the IP limiter", async () => {
    const user = await createUser();
    const app = makeApp({ rateLimits: { loginIpLimit: 2, loginPairLimit: 50 } });
    for (let i = 0; i < 4; i += 1) {
      const ok = await post(app, "/api/auth/login").send({ email: user.email, password: PASSWORD });
      expect(ok.status).toBe(200);
    }
  });

  it("limits registrations per IP, counting every attempt", async () => {
    const app = makeApp({ rateLimits: { registerLimit: 2 } });
    expect((await register(app, uniqueEmail())).status).toBe(201);
    expect((await register(app, uniqueEmail(), "short")).status).toBe(400);
    const limited = await register(app, uniqueEmail());
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("RATE_LIMITED");
  });
});
