import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createApp } from "./app.js";
import { readEnv } from "./env.js";
import { errorHandler } from "./error-handler.js";
import { authJsonParser } from "./json-body.js";

const BASE_ENV = { DATABASE_URL: "postgresql://unused:unused@localhost:5432/unused" };
// These tests never log in, so the dummy hash is never read.
const UNUSED = { dummyHash: "unused-in-these-tests" };

function stubPrisma(queryRaw: () => Promise<unknown>): PrismaClient {
  return { $queryRaw: queryRaw } as unknown as PrismaClient;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("health and routing without a database", () => {
  it("returns 503 and logs a redacted diagnostic when the database query fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const prisma = stubPrisma(() => Promise.reject(new Error("password=secret host=db")));
    const app = createApp(prisma, readEnv({ ...BASE_ENV, NODE_ENV: "test" }), UNUSED);

    const response = await request(app).get("/api/health");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: "error", database: "down" });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0]?.[0])).not.toContain("secret");
  });

  it("returns 503 within the timeout when the database query never settles", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const app = createApp(
      stubPrisma(() => new Promise<never>(() => undefined)),
      readEnv({ ...BASE_ENV, NODE_ENV: "test" }),
      { ...UNUSED, healthTimeoutMs: 50 },
    );

    const started = Date.now();
    const response = await request(app).get("/api/health");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: "error", database: "down" });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(String(logged.mock.calls[0]?.[0])).toContain("HealthTimeoutError");
  });

  it("does not surface an unhandled rejection when a timed-out query fails later", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const unhandled = vi.fn();
    process.once("unhandledRejection", unhandled);
    let rejectLate: (reason: Error) => void = () => undefined;
    const app = createApp(
      stubPrisma(
        () =>
          new Promise<never>((_resolve, reject) => {
            rejectLate = reject;
          }),
      ),
      readEnv({ ...BASE_ENV, NODE_ENV: "test" }),
      { ...UNUSED, healthTimeoutMs: 20 },
    );

    const response = await request(app).get("/api/health");
    rejectLate(new Error("late failure"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    process.removeListener("unhandledRejection", unhandled);

    expect(response.status).toBe(503);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("returns 200 when the database query succeeds", async () => {
    const app = createApp(
      stubPrisma(() => Promise.resolve([{ "?column?": 1 }])),
      readEnv({ ...BASE_ENV, NODE_ENV: "test" }),
      UNUSED,
    );
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", database: "up" });
  });

  it("returns a JSON 404 for unknown routes", async () => {
    const app = createApp(
      stubPrisma(() => Promise.resolve([])),
      readEnv({ ...BASE_ENV, NODE_ENV: "test" }),
      UNUSED,
    );
    const response = await request(app).get("/api/nope");
    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: { code: "NOT_FOUND", message: "The resource was not found." } });
  });
});

describe("request security defaults", () => {
  const origin = "http://localhost:4200";

  it("allows credentialed CORS outside production", async () => {
    const app = createApp(
      stubPrisma(() => Promise.resolve([])),
      readEnv({ ...BASE_ENV, NODE_ENV: "development" }),
      UNUSED,
    );
    const response = await request(app).get("/api/health").set("Origin", origin);
    expect(response.headers["access-control-allow-origin"]).toBe(origin);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("does not mount CORS in production (same-origin)", async () => {
    const app = createApp(
      stubPrisma(() => Promise.resolve([])),
      readEnv({ ...BASE_ENV, NODE_ENV: "production", CLIENT_ORIGIN: origin }),
      UNUSED,
    );
    const response = await request(app).get("/api/health").set("Origin", origin);
    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(response.headers["vary"]).toBeUndefined();
  });

  it("trusts one proxy hop in production and none locally", () => {
    const production = createApp(
      stubPrisma(() => Promise.resolve([])),
      readEnv({ ...BASE_ENV, NODE_ENV: "production", CLIENT_ORIGIN: origin }),
      UNUSED,
    );
    const development = createApp(
      stubPrisma(() => Promise.resolve([])),
      readEnv({ ...BASE_ENV, NODE_ENV: "development" }),
      UNUSED,
    );
    expect(production.get("trust proxy")).toBe(1);
    expect(development.get("trust proxy")).toBe(false);
  });
});

describe("errorHandler", () => {
  function appWithRoutes(): express.Express {
    const app = express();
    app.post("/json", authJsonParser(), (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.get("/boom", () => {
      throw new Error("sensitive internal detail");
    });
    app.use(errorHandler);
    return app;
  }

  it("turns malformed JSON into 400, not 500", async () => {
    const response = await request(appWithRoutes())
      .post("/json")
      .set("Content-Type", "application/json")
      .send("{ not json");
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: { code: "BAD_REQUEST", message: "The request could not be understood." } });
  });

  it("turns an oversized JSON body into 413, not 500", async () => {
    const response = await request(appWithRoutes())
      .post("/json")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ filler: "x".repeat(101 * 1024) }));
    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: { code: "PAYLOAD_TOO_LARGE", message: "The request body is too large." } });
  });

  it("accepts valid JSON under the limit", async () => {
    const response = await request(appWithRoutes()).post("/json").send({ ok: true });
    expect(response.status).toBe(200);
  });

  it("returns an opaque 500 and logs only the error class", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await request(appWithRoutes()).get("/boom");
    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: { code: "INTERNAL_ERROR", message: "Something went wrong." } });
    expect(JSON.stringify(response.body)).not.toContain("sensitive");
    expect(logged).toHaveBeenCalledTimes(1);
    const line = String(logged.mock.calls[0]?.[0]);
    expect(line).toContain("GET /boom");
    expect(line).not.toContain("sensitive");
  });

  it("delegates to Express when headers were already sent", () => {
    const next = vi.fn();
    const status = vi.fn();
    const error = new Error("late failure");
    errorHandler(error, { method: "GET", path: "/stream" } as express.Request, {
      headersSent: true,
      status,
    } as unknown as express.Response, next);
    expect(next).toHaveBeenCalledWith(error);
    expect(status).not.toHaveBeenCalled();
  });
});
