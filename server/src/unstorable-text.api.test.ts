import type { Express } from "express";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createPrismaClient } from "./db.js";
import { apiClient, createForm, createTestUser, saveForm, textField, updateBody, type ApiClient, type SavedForm, type TestUser } from "./testing/api-harness.js";
import { readTestEnv } from "./testing/test-database.js";
import { isStorableText } from "./text.js";

// PostgreSQL text and jsonb cannot hold U+0000, and a lone surrogate has no UTF-8 form. Both used
// to pass validation and fail on insert as a 500 (a lone surrogate was silently replaced). Every
// string the API stores is now refused with a 400 instead.

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const EMAIL_DOMAIN = "@unstorable-text-test.example";

const UNSTORABLE = [
  ["a NUL character", "a\u0000b"],
  ["a lone high surrogate", "a\ud800b"],
  ["a lone low surrogate", "a\udc00b"],
] as const;

let app: Express;
let api: ApiClient;
let owner: TestUser;

beforeAll(async () => {
  await prisma.$connect();
  app = createApp(prisma, env, { dummyHash: "unused-dummy-hash", publicRateLimits: { getLimit: 100_000, postLimit: 100_000 } });
  api = apiClient(app, env);
});

afterEach(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: EMAIL_DOMAIN } } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("isStorableText", () => {
  it("accepts ordinary text, emoji pairs and control characters other than NUL", () => {
    for (const value of ["", "plain", "héllo", "日本語", "😀", "tab\there", "\u0001"]) {
      expect(isStorableText(value)).toBe(true);
    }
  });

  it("refuses NUL and unpaired surrogates", () => {
    for (const [, value] of UNSTORABLE) {
      expect(isStorableText(value)).toBe(false);
    }
  });
});

describe("forms API", () => {
  async function draft(): Promise<SavedForm> {
    owner = await createTestUser(prisma, EMAIL_DOMAIN);
    return createForm(api, owner);
  }

  describe.each(UNSTORABLE)("with %s", (_name, bad) => {
    it.each([
      ["title", { title: bad }, "title"],
      ["description", { description: bad }, "description"],
      ["thank-you message", { thankYouMessage: bad }, "thankYouMessage"],
      ["label", { fields: [textField(bad)] }, "fields.0.label"],
      ["placeholder", { fields: [textField("Q", { placeholder: bad })] }, "fields.0.placeholder"],
      ["option", { fields: [{ type: "DROPDOWN", label: "Q", required: false, options: ["ok", bad] }] }, "fields.0.options.1"],
    ])("rejects it in the %s with a 400 and stores nothing", async (_field, changes, path) => {
      const form = await draft();
      const response = await api.put(`/api/forms/${form.id}`, owner).send(updateBody(form, changes));
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_FAILED");
      expect(response.body.error.details.fields).toContainEqual({ path, code: "FIELD_INVALID" });
      const stored = await prisma.form.findUniqueOrThrow({ where: { id: form.id }, select: { title: true, updatedAt: true } });
      expect(stored.title).toBe(form.title);
      expect(stored.updatedAt.toISOString()).toBe(form.updatedAt);
    });

    it("rejects it in a new form's title on create", async () => {
      owner = await createTestUser(prisma, EMAIL_DOMAIN);
      const response = await api.post("/api/forms", owner).send({ title: bad });
      expect(response.status).toBe(400);
    });
  });

  it("still accepts emoji and non-Latin text", async () => {
    const form = await draft();
    const saved = await saveForm(api, owner, form, { description: "日本語 😀", fields: [textField("Café 😀")] });
    expect(saved.fields[0]?.label).toBe("Café 😀");
  });
});

describe("public submissions", () => {
  async function published(): Promise<{ slug: string; ids: Record<"short" | "long" | "email", string> }> {
    owner = await createTestUser(prisma, EMAIL_DOMAIN);
    const form = await saveForm(api, owner, await createForm(api, owner), {
      status: "PUBLISHED",
      fields: [textField("Short"), { type: "LONG_TEXT", label: "Long", required: false }, { type: "EMAIL", label: "Email", required: false }],
    });
    const idOf = (label: string): string => form.fields.find((field) => field.label === label)?.id ?? "";
    return { slug: form.slug, ids: { short: idOf("Short"), long: idOf("Long"), email: idOf("Email") } };
  }

  describe.each(UNSTORABLE)("with %s", (_name, bad) => {
    it.each(["short", "long", "email"] as const)("rejects it in a %s answer with a 400 and stores nothing", async (kind) => {
      const { slug, ids } = await published();
      const response = await api.post(`/api/public/forms/${slug}/submissions`).send({ answers: { [ids[kind]]: kind === "email" ? `a${bad}@example.com` : bad } });
      expect(response.status).toBe(400);
      expect(response.body.error.details.fields).toEqual([{ path: `answers.${ids[kind]}`, code: "FIELD_INVALID" }]);
      expect(await prisma.submission.count({ where: { form: { userId: owner.id } } })).toBe(0);
    });
  });

  it("still stores emoji and non-Latin answers", async () => {
    const { slug, ids } = await published();
    const response = await api.post(`/api/public/forms/${slug}/submissions`).send({ answers: { [ids.short]: "Zoë 😀 日本語" } });
    expect(response.status).toBe(201);
  });
});
