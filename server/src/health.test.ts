import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createPrismaClient } from "./db.js";
import { readTestEnv } from "./testing/test-database.js";

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const app = createApp(prisma, env, { dummyHash: "unused-in-these-tests" });

describe("GET /api/health against the test database", () => {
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
