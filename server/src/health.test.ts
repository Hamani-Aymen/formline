import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createPrismaClient } from "./db.js";
import { readEnv } from "./env.js";

const env = readEnv({
  ...process.env,
  NODE_ENV: "test",
});
const prisma = createPrismaClient(env.DATABASE_URL);
const app = createApp(prisma, env);

describe("GET /api/health", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("reports process readiness and database connectivity", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok", database: "up" });
  });
});
