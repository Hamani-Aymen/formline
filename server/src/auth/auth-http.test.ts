import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import express, { type Express } from "express";
import request, { type Response as SuperResponse } from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../api-error.js";
import { createApp, type AppOptions } from "../app.js";
import { readEnv, type Env } from "../env.js";
import { errorHandler } from "../error-handler.js";
import { mapParserError } from "../json-body.js";
import { requestId } from "../request-id.js";
import type { AuthService } from "./auth.service.js";
import { clientKey, MissingClientAddressError } from "./rate-limits.js";
import { createAuthRouter } from "./routes.js";
import type { SessionStore } from "./session.js";

// HTTP-level tests that need no database: the real app (guards, parsers, limiters, cookies,
// error handler) is built over a fake `AuthService`. Nothing here reaches PostgreSQL.

const ORIGIN = "http://localhost:3000";
const DATABASE_URL = "postgresql://unused:unused@localhost:5432/unused";
const testEnv: Env = readEnv({
  DATABASE_URL,
  NODE_ENV: "test",
  CLIENT_ORIGIN: ORIGIN,
});
const productionEnv: Env = readEnv({
  DATABASE_URL,
  NODE_ENV: "production",
  CLIENT_ORIGIN: ORIGIN,
});
const UNUSED_PRISMA = {
  $queryRaw: () => Promise.resolve([]),
} as unknown as PrismaClient;
const USER = { id: "u1", email: "a@example.com", name: "A" };
const LOGIN_BODY = { email: "a@example.com", password: "some password value" };

function fakeService(overrides: Partial<AuthService> = {}): AuthService {
  return {
    register: () => Promise.resolve({ kind: "email-taken" }),
    login: () => Promise.resolve({ kind: "invalid-credentials" }),
    logout: () => Promise.resolve(),
    ...overrides,
  };
}

function makeApp(
  service: AuthService,
  options: Partial<AppOptions> = {},
  env: Env = testEnv,
): Express {
  return createApp(UNUSED_PRISMA, env, {
    dummyHash: "unused-in-these-tests",
    authService: service,
    ...options,
  });
}

function post(app: Express, path: string): request.Test {
  return request(app)
    .post(path)
    .set("Origin", ORIGIN)
    .set("X-Formline-Request", "1");
}

function login(app: Express, email: string = LOGIN_BODY.email): request.Test {
  return post(app, "/api/auth/login").send({
    email,
    password: LOGIN_BODY.password,
  });
}

function setCookies(response: SuperResponse): string[] {
  const header = response.headers["set-cookie"];
  return Array.isArray(header) ? header : [];
}

describe("login limiters count the statuses of plan 9.2 / D20", () => {
  it("counts validation failures (400) against the per-IP limiter", async () => {
    const app = makeApp(fakeService(), {
      rateLimits: { loginIpLimit: 2, loginPairLimit: 50 },
    });
    const invalid = (): request.Test => post(app, "/api/auth/login").send({});
    expect((await invalid()).status).toBe(400);
    expect((await invalid()).status).toBe(400);
    expect((await invalid()).status).toBe(429);
  });

  it("counts oversized bodies (413) and unsupported encodings (415) against the per-IP limiter", async () => {
    const tooLarge = makeApp(fakeService(), {
      rateLimits: { loginIpLimit: 2, loginPairLimit: 50 },
    });
    const huge = (): request.Test =>
      post(tooLarge, "/api/auth/login")
        .set("Content-Type", "application/json")
        .send(JSON.stringify({ filler: "x".repeat(101 * 1024) }));
    expect((await huge()).status).toBe(413);
    expect((await huge()).status).toBe(413);
    expect((await huge()).status).toBe(429);

    const unsupported = makeApp(fakeService(), {
      rateLimits: { loginIpLimit: 2, loginPairLimit: 50 },
    });
    const unsupportedEncoding = (): request.Test =>
      post(unsupported, "/api/auth/login")
        .set("Content-Type", "application/json")
        .set("Content-Encoding", "compress")
        .send("{}");
    expect((await unsupportedEncoding()).status).toBe(415);
    expect((await unsupportedEncoding()).status).toBe(415);
    expect((await unsupportedEncoding()).status).toBe(429);
  });

  it("counts a 429 produced by the pair limiter against the per-IP limiter", async () => {
    const app = makeApp(fakeService(), {
      rateLimits: { loginIpLimit: 3, loginPairLimit: 2 },
    });
    expect((await login(app, "a@example.com")).status).toBe(401);
    expect((await login(app, "a@example.com")).status).toBe(401);
    expect((await login(app, "a@example.com")).status).toBe(429);
    // The pair 429 was the third counted attempt, so a different email is now limited per IP.
    expect((await login(app, "b@example.com")).status).toBe(429);
  });

  it("counts 5xx for neither limiter", async () => {
    let failing = true;
    const service = fakeService({
      login: () =>
        failing
          ? Promise.reject(new Error("database down"))
          : Promise.resolve({ kind: "invalid-credentials" }),
    });
    const app = makeApp(service, {
      rateLimits: { loginIpLimit: 2, loginPairLimit: 2 },
    });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect((await login(app)).status).toBe(500);
    }
    failing = false;
    expect((await login(app)).status).toBe(401);
  });

  it("counts only 401 against the pair limiter", async () => {
    let signedIn = false;
    const service = fakeService({
      login: () =>
        Promise.resolve(
          signedIn
            ? { kind: "signed-in", user: USER, token: "tok" }
            : { kind: "invalid-credentials" },
        ),
    });
    const app = makeApp(service, {
      rateLimits: { loginIpLimit: 50, loginPairLimit: 2 },
    });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      signedIn = true;
      expect((await login(app)).status).toBe(200);
    }
    signedIn = false;
    expect((await login(app)).status).toBe(401);
    expect((await login(app)).status).toBe(401);
    expect((await login(app)).status).toBe(429);
  });

  it("counts every registration attempt, including a 5xx", async () => {
    const service = fakeService({
      register: () => Promise.reject(new Error("database down")),
    });
    const app = makeApp(service, { rateLimits: { registerLimit: 2 } });
    const attempt = (): request.Test =>
      post(app, "/api/auth/register").send({
        name: "A",
        email: "a@example.com",
        password: "correct horse battery staple 42",
      });
    expect((await attempt()).status).toBe(500);
    expect((await attempt()).status).toBe(500);
    expect((await attempt()).status).toBe(429);
  });
});

describe("429 responses carry one accurate Retry-After", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sets a single integer Retry-After inside the window and the draft-7 RateLimit headers", async () => {
    const app = makeApp(fakeService(), {
      rateLimits: { loginIpLimit: 1, loginPairLimit: 50 },
    });
    await login(app);
    const limited = await login(app);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("RATE_LIMITED");
    const retryAfter = limited.headers["retry-after"];
    expect(typeof retryAfter).toBe("string");
    expect(String(retryAfter)).toMatch(/^\d+$/u);
    expect(Number(retryAfter)).toBeGreaterThan(0);
    expect(Number(retryAfter)).toBeLessThanOrEqual(15 * 60);
    expect(limited.headers["ratelimit"]).toBeDefined();
    expect(limited.headers["ratelimit-policy"]).toBeDefined();
  });

  it("reports the time left in the window, not the whole window, mid-window", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-01-15T12:00:00.000Z"));
    const app = makeApp(fakeService(), {
      rateLimits: { loginIpLimit: 1, loginPairLimit: 50 },
    });
    await login(app);
    vi.setSystemTime(new Date("2030-01-15T12:10:00.000Z"));
    const limited = await login(app);
    expect(limited.status).toBe(429);
    expect(String(limited.headers["retry-after"])).toBe(String(5 * 60));
  });
});

describe("client address handling (R-D11)", () => {
  it("fails closed with an error when a request has no client address", () => {
    expect(() => clientKey({ ip: undefined })).toThrow(
      MissingClientAddressError,
    );
  });

  it.each([
    ["/login", { email: LOGIN_BODY.email, password: LOGIN_BODY.password }],
    [
      "/register",
      {
        name: "A",
        email: "a@example.com",
        password: "correct horse battery staple 42",
      },
    ],
  ])(
    "answers 500 INTERNAL_ERROR on %s when req.ip is undefined, and never reaches the use case",
    async (path, body) => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      try {
        let serviceCalls = 0;
        const countCall = (): Promise<never> => {
          serviceCalls += 1;
          return Promise.reject(new Error("must not be called"));
        };
        const store: SessionStore = {
          findByTokenHash: () => Promise.resolve(null),
          findStateById: () => Promise.resolve(null),
          deleteIfExpired: () => Promise.resolve(0),
          renew: () => Promise.resolve(0),
        };
        // A bare app around the real auth router and error handler. The only fake is a middleware
        // that hides the client address, which a real socket never does.
        const app = express();
        app.use("/api", requestId);
        app.use((req, _res, next) => {
          Object.defineProperty(req, "ip", {
            value: undefined,
            configurable: true,
          });
          next();
        });
        app.use(
          "/api/auth",
          createAuthRouter({
            service: fakeService({ login: countCall, register: countCall }),
            env: testEnv,
            store,
            now: () => new Date(),
            rateLimits: {},
          }),
        );
        app.use(errorHandler);

        const response = await request(app)
          .post(`/api/auth${path}`)
          .set("Origin", ORIGIN)
          .set("X-Formline-Request", "1")
          .send(body);
        expect(response.status).toBe(500);
        expect(response.body.error.code).toBe("INTERNAL_ERROR");
        expect(setCookies(response)).toEqual([]);
        expect(serviceCalls).toBe(0);
        // The 500 came from the missing address, not from some other failure.
        expect(consoleError).toHaveBeenCalledWith(
          expect.stringContaining("MissingClientAddressError"),
        );
      } finally {
        consoleError.mockRestore();
      }
    },
  );

  it("keys IPv6 clients by their /56 prefix", () => {
    expect(clientKey({ ip: "2001:db8:abcd:12::1" })).toBe(
      clientKey({ ip: "2001:db8:abcd:12::ffff" }),
    );
  });
});

describe("session cookie attributes in production", () => {
  const COOKIE = "__Host-formline_session";

  it("sets a __Host- cookie that is Secure, HttpOnly, SameSite=Lax, Path=/ and has no Domain", async () => {
    const service = fakeService({
      login: () =>
        Promise.resolve({ kind: "signed-in", user: USER, token: "tok" }),
    });
    const response = await login(makeApp(service, {}, productionEnv));
    expect(response.status).toBe(200);
    const cookies = setCookies(response);
    expect(cookies).toHaveLength(1);
    const cookie = cookies[0] ?? "";
    expect(cookie.startsWith(`${COOKIE}=tok;`)).toBe(true);
    expect(cookie).toMatch(/;\s*Path=\//u);
    expect(cookie).toMatch(/;\s*HttpOnly/u);
    expect(cookie).toMatch(/;\s*Secure/u);
    expect(cookie).toMatch(/;\s*SameSite=Lax/u);
    expect(cookie).toMatch(/;\s*Max-Age=604800/u);
    expect(cookie).not.toMatch(/Domain=/iu);
  });

  it("clears it with the same attributes on logout", async () => {
    const response = await post(
      makeApp(fakeService(), {}, productionEnv),
      "/api/auth/logout",
    );
    expect(response.status).toBe(204);
    const cookie = setCookies(response)[0] ?? "";
    expect(cookie.startsWith(`${COOKIE}=;`)).toBe(true);
    expect(cookie).toMatch(/;\s*Path=\//u);
    expect(cookie).toMatch(/;\s*HttpOnly/u);
    expect(cookie).toMatch(/;\s*Secure/u);
    expect(cookie).toMatch(/;\s*SameSite=Lax/u);
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/u);
    expect(cookie).not.toMatch(/Domain=/iu);
  });
});

describe("no cookie unless the use case fully succeeded (F7)", () => {
  it("sends no Set-Cookie when login rejects after verification", async () => {
    const service = fakeService({
      login: () => Promise.reject(new Error("database down")),
    });
    const response = await login(makeApp(service));
    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe("INTERNAL_ERROR");
    expect(setCookies(response)).toEqual([]);
  });

  it("sends no Set-Cookie when register rejects", async () => {
    const service = fakeService({
      register: () => Promise.reject(new Error("database down")),
    });
    const response = await post(makeApp(service), "/api/auth/register").send({
      name: "A",
      email: "a@example.com",
      password: "correct horse battery staple 42",
    });
    expect(response.status).toBe(500);
    expect(setCookies(response)).toEqual([]);
  });

  it("answers 409 for a taken email and a password policy failure as a field issue, both without a cookie", async () => {
    const taken = await post(makeApp(fakeService()), "/api/auth/register").send(
      {
        name: "A",
        email: "a@example.com",
        password: "correct horse battery staple 42",
      },
    );
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe("EMAIL_ALREADY_REGISTERED");
    expect(setCookies(taken)).toEqual([]);

    const weak = await post(
      makeApp(
        fakeService({
          register: () =>
            Promise.resolve({
              kind: "password-policy",
              code: "PASSWORD_COMMON",
            }),
        }),
      ),
      "/api/auth/register",
    ).send({
      name: "A",
      email: "a@example.com",
      password: "correct horse battery staple 42",
    });
    expect(weak.status).toBe(400);
    expect(weak.body.error.details.fields).toEqual([
      { path: "password", code: "PASSWORD_COMMON" },
    ]);
    expect(setCookies(weak)).toEqual([]);
  });
});

interface RawResult {
  status: number;
  code: string | undefined;
}

// Sends the body bytes exactly as given. supertest would JSON-serialize a Buffer, which is not
// what the compressed-body cases need.
async function rawLogin(
  app: Express,
  headers: Record<string, string>,
  body: Uint8Array,
): Promise<RawResult> {
  const server: Server = app.listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { Origin: ORIGIN, "X-Formline-Request": "1", ...headers },
      body,
    });
    const parsed = (await response.json().catch(() => ({}))) as {
      error?: { code?: string };
    };
    return { status: response.status, code: parsed.error?.code };
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }
}

describe("request body parsing", () => {
  const JSON_BYTES = new TextEncoder().encode(JSON.stringify(LOGIN_BODY));

  it("treats a body without a Content-Type as empty and answers a validation error", async () => {
    expect(await rawLogin(makeApp(fakeService()), {}, JSON_BYTES)).toEqual({
      status: 400,
      code: "VALIDATION_FAILED",
    });
  });

  it("rejects a JSON array body as a validation error", async () => {
    const response = await post(makeApp(fakeService()), "/api/auth/login")
      .set("Content-Type", "application/json")
      .send("[]");
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("answers 415 for an unsupported Content-Encoding", async () => {
    // body-parser decodes gzip, deflate and br, so `compress` is an unsupported value.
    const result = await rawLogin(
      makeApp(fakeService()),
      { "Content-Type": "application/json", "Content-Encoding": "compress" },
      JSON_BYTES,
    );
    expect(result).toEqual({ status: 415, code: "UNSUPPORTED_MEDIA_TYPE" });
  });

  it("answers 400 for a corrupt gzip body", async () => {
    const result = await rawLogin(
      makeApp(fakeService()),
      { "Content-Type": "application/json", "Content-Encoding": "gzip" },
      new TextEncoder().encode("this is not gzip data"),
    );
    expect(result).toEqual({ status: 400, code: "BAD_REQUEST" });
  });

  it("decodes a valid gzip body", async () => {
    const result = await rawLogin(
      makeApp(fakeService()),
      { "Content-Type": "application/json", "Content-Encoding": "gzip" },
      gzipSync(JSON_BYTES),
    );
    expect(result).toEqual({ status: 401, code: "INVALID_CREDENTIALS" });
  });

  it("answers a malformed percent-encoded /api path with the JSON 404", async () => {
    const response = await request(makeApp(fakeService())).get("/api/%E0%A4%A");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });
});

describe("mapParserError", () => {
  function mapped(err: unknown): unknown {
    const result = mapParserError(err);
    return result instanceof ApiError
      ? { status: result.status, code: result.code }
      : result;
  }

  it.each([
    ["entity.too.large", 413, "PAYLOAD_TOO_LARGE"],
    ["entity.parse.failed", 400, "BAD_REQUEST"],
    ["request.aborted", 400, "BAD_REQUEST"],
    ["request.size.invalid", 400, "BAD_REQUEST"],
    ["charset.unsupported", 415, "UNSUPPORTED_MEDIA_TYPE"],
    ["encoding.unsupported", 415, "UNSUPPORTED_MEDIA_TYPE"],
  ])("maps %s to %i %s", (type, status, code) => {
    expect(mapped({ type })).toEqual({ status, code });
  });

  it("maps an untyped 400 (corrupt compressed body) to BAD_REQUEST", () => {
    expect(mapped({ status: 400 })).toEqual({
      status: 400,
      code: "BAD_REQUEST",
    });
  });

  it("returns anything else unchanged so it ends up as a 500", () => {
    const unknownType = { type: "something.else", status: 400 };
    const untyped = new Error("boom");
    expect(mapParserError(unknownType)).toBe(unknownType);
    expect(mapParserError(untyped)).toBe(untyped);
    expect(mapParserError({ status: 413 })).toEqual({ status: 413 });
  });
});
