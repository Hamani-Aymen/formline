import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createApp } from "./app.js";
import { readEnv } from "./env.js";

const INDEX = "<!doctype html><title>Formline test shell</title>";
const dir = mkdtempSync(join(tmpdir(), "formline-static-"));
const env = readEnv({
  DATABASE_URL: "postgresql://unused:unused@localhost:5432/unused",
  NODE_ENV: "production",
  CLIENT_ORIGIN: "http://localhost:3000",
});
const app = createApp({ $queryRaw: () => Promise.resolve([]) } as unknown as PrismaClient, env, {
  dummyHash: "unused-in-these-tests",
  staticDir: dir,
});

beforeAll(() => {
  writeFileSync(join(dir, "index.html"), INDEX);
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "main-ABC12345.js"), "console.log('x');");
  writeFileSync(join(dir, "favicon.ico"), "icon");
  writeFileSync(join(dir, "my-documentation.html"), "<p>not fingerprinted</p>");
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("static files and SPA fallback", () => {
  it("serves index.html at / and revalidates it", async () => {
    const response = await request(app).get("/").set("Accept", "text/html");
    expect(response.status).toBe(200);
    expect(response.text).toBe(INDEX);
    expect(response.headers["cache-control"]).toBe("no-cache");
  });

  it("falls back to index.html for client routes that accept HTML", async () => {
    for (const path of ["/dashboard", "/login", "/register", "/some/deep/route"]) {
      const response = await request(app).get(path).set("Accept", "text/html");
      expect(response.status, path).toBe(200);
      expect(response.text, path).toBe(INDEX);
    }
  });

  it("serves fingerprinted assets as immutable", async () => {
    const response = await request(app).get("/main-ABC12345.js");
    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  it("revalidates files whose names are not fingerprinted", async () => {
    for (const path of ["/favicon.ico", "/my-documentation.html"]) {
      const response = await request(app).get(path);
      expect(response.status, path).toBe(200);
      expect(response.headers["cache-control"], path).toBe("no-cache");
    }
  });

  it("sends X-Request-Id on API responses only (D1)", async () => {
    const api = await request(app).get("/api/health");
    expect(typeof api.headers["x-request-id"]).toBe("string");
    const asset = await request(app).get("/main-ABC12345.js");
    expect(asset.headers["x-request-id"]).toBeUndefined();
    const page = await request(app).get("/dashboard").set("Accept", "text/html");
    expect(page.headers["x-request-id"]).toBeUndefined();
  });

  it("answers a missing asset with the JSON 404, not the SPA shell", async () => {
    const response = await request(app).get("/missing-file.js").set("Accept", "*/*");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("never falls back to the SPA for /api paths", async () => {
    const response = await request(app).get("/api/unknown").set("Accept", "text/html");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("does not serve the shell to non-HTML clients or to non-GET methods", async () => {
    const json = await request(app).get("/dashboard").set("Accept", "application/json");
    expect(json.status).toBe(404);
    const post = await request(app).post("/dashboard").send({});
    expect(post.status).toBe(404);
  });

  it("survives a malformed percent-encoded path", async () => {
    const response = await request(app).get("/%E0%A4%A").set("Accept", "text/html");
    expect(response.status).toBeLessThan(500);
  });
});

describe("Content-Security-Policy", () => {
  it("sends the explicit directive set without upgrade-insecure-requests", async () => {
    const response = await request(app).get("/").set("Accept", "text/html");
    const csp = String(response.headers["content-security-policy"]);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/u);
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("sends the same policy on API responses", async () => {
    const response = await request(app).get("/api/health");
    expect(String(response.headers["content-security-policy"])).toContain("default-src 'self'");
  });
});
