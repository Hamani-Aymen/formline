import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "./db.js";
import { isUniqueViolation, isUniqueViolationOn } from "./db-errors.js";
import { readTestEnv } from "./testing/test-database.js";

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const SLUG_CONSTRAINT = "FormSlug_slug_key";

async function failure(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error("expected the statement to fail");
}

describe("isUniqueViolationOn", () => {
  const email = `db-errors-${randomUUID()}@db-errors-test.example`;
  const slug = `db-errors-${randomUUID()}`;

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: "@db-errors-test.example" } } });
    await prisma.$disconnect();
  });

  it("recognises a taken slug from the real Prisma error, and nothing else as a taken slug", async () => {
    const user = await prisma.user.create({ data: { email, name: "T", passwordHash: "x" } });
    const create = (): Promise<unknown> =>
      prisma.form.create({
        data: { user: { connect: { id: user.id } }, title: "t", status: "DRAFT", thankYouMessage: "t", formSlug: { create: { slug, reserved: false } } },
      });
    await create();
    const slugError = await failure(create());
    const emailError = await failure(prisma.user.create({ data: { email, name: "T", passwordHash: "x" } }));

    expect(isUniqueViolation(slugError)).toBe(true);
    expect(isUniqueViolation(emailError)).toBe(true);
    expect(isUniqueViolationOn(slugError, SLUG_CONSTRAINT)).toBe(true);
    expect(isUniqueViolationOn(emailError, SLUG_CONSTRAINT)).toBe(false);
  });

  it("reads the constraint from a pg error, a nested cause and an unrelated error", () => {
    expect(isUniqueViolationOn({ code: "23505", constraint: SLUG_CONSTRAINT }, SLUG_CONSTRAINT)).toBe(true);
    expect(isUniqueViolationOn({ code: "X", cause: { code: "23505", constraint: SLUG_CONSTRAINT } }, SLUG_CONSTRAINT)).toBe(true);
    expect(isUniqueViolationOn({ code: "23505", constraint: "User_email_key" }, SLUG_CONSTRAINT)).toBe(false);
    expect(isUniqueViolationOn({ code: "P2002" }, SLUG_CONSTRAINT)).toBe(false);
    expect(isUniqueViolationOn({ code: "23514", constraint: SLUG_CONSTRAINT }, SLUG_CONSTRAINT)).toBe(false);
    expect(isUniqueViolationOn(new Error("boom"), SLUG_CONSTRAINT)).toBe(false);
    expect(isUniqueViolationOn(null, SLUG_CONSTRAINT)).toBe(false);
  });
});
