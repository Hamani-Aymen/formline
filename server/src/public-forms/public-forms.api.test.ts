import type { Express } from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp, type AppOptions } from "../app.js";
import { createPrismaClient } from "../db.js";
import {
  apiClient,
  createForm,
  createTestUser,
  saveForm,
  textField,
  updateBody as updateBodyFor,
  type ApiClient,
  type FieldBody,
  type SavedForm,
  type TestUser,
} from "../testing/api-harness.js";
import { waitUntilBlockedBy } from "../testing/lock-wait.js";
import { createSideClient } from "../testing/seed-harness.js";
import { readTestEnv } from "../testing/test-database.js";

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const EMAIL_DOMAIN = "@public-forms-api-test.example";

function makeApp(options: Partial<AppOptions> = {}): Express {
  return createApp(prisma, env, { dummyHash: "unused-dummy-hash", ...options });
}

let app: Express;
let api: ApiClient;
let owner: TestUser;

beforeAll(async () => {
  await prisma.$connect();
  // The shared app has high limits so the other tests never hit them; the limit tests build their own.
  app = makeApp({ publicRateLimits: { getLimit: 100_000, postLimit: 100_000 } });
  api = apiClient(app, env);
});

afterEach(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: EMAIL_DOMAIN } } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

const CHOICES = ["Red", "Green", "Blue"];

interface Published {
  form: SavedForm;
  ids: Record<"name" | "email" | "age" | "color" | "tags" | "rating" | "notes" | "heading", string>;
}

/** A published form with one field of every answerable kind, plus a heading. */
async function publishedForm(): Promise<Published> {
  owner = await createTestUser(prisma, EMAIL_DOMAIN);
  const draft = await createForm(api, owner);
  const form = await saveForm(api, owner, draft, {
    status: "PUBLISHED",
    thankYouMessage: "Thanks a lot!",
    fields: [
      { type: "HEADING", label: "About you", required: false },
      textField("Name", { required: true }),
      { type: "EMAIL", label: "Email", required: false },
      { type: "NUMBER", label: "Age", required: false },
      { type: "MULTIPLE_CHOICE", label: "Color", required: false, options: CHOICES },
      { type: "CHECKBOXES", label: "Tags", required: false, options: CHOICES },
      { type: "RATING", label: "Rating", required: false },
      { type: "LONG_TEXT", label: "Notes", required: false },
    ],
  });
  const idOf = (label: string): string => {
    const found = form.fields.find((field) => field.label === label);
    if (found === undefined) {
      throw new Error(`no field ${label}`);
    }
    return found.id;
  };
  return {
    form,
    ids: {
      heading: idOf("About you"),
      name: idOf("Name"),
      email: idOf("Email"),
      age: idOf("Age"),
      color: idOf("Color"),
      tags: idOf("Tags"),
      rating: idOf("Rating"),
      notes: idOf("Notes"),
    },
  };
}

describe("GET /api/public/forms/:slug", () => {
  it("returns a published form without a session and without leaking owner data", async () => {
    const { form, ids } = await publishedForm();
    const response = await api.get(`/api/public/forms/${form.slug}`);
    expect(response.status).toBe(200);
    expect(Object.keys(response.body)).toEqual(["form"]);
    expect(Object.keys(response.body.form).sort()).toEqual(["description", "fields", "title"]);
    expect(response.body.form.title).toBe(form.title);
    expect(response.body.form.fields.map((field: { id: string }) => field.id)).toContain(ids.name);
    expect(JSON.stringify(response.body)).not.toContain(owner.id);
  });

  it("answers the same 404 for a draft, a missing form and a malformed slug", async () => {
    owner = await createTestUser(prisma, EMAIL_DOMAIN);
    const draft = await createForm(api, owner);
    const responses = await Promise.all([
      api.get(`/api/public/forms/${draft.slug}`),
      api.get("/api/public/forms/no-such-form-anywhere"),
      api.get("/api/public/forms/UPPER_case"),
      api.get(`/api/public/forms/${"a".repeat(65)}`),
      api.get("/api/public/forms/%E0%A4%A"),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual(responses[0]?.body);
    }
  });

  it("returns 404 again after the form is unpublished (the slug stays fixed)", async () => {
    const { form } = await publishedForm();
    await saveForm(api, owner, form, { status: "DRAFT" });
    expect((await api.get(`/api/public/forms/${form.slug}`)).status).toBe(404);
  });
});

describe("POST /api/public/forms/:slug/submissions", () => {
  const submit = (slug: string, body: unknown): request.Test => api.post(`/api/public/forms/${slug}/submissions`).send(body as object);

  it("stores a valid submission with a snapshot of the form and returns the thank-you message", async () => {
    const { form, ids } = await publishedForm();
    const response = await submit(form.slug, {
      answers: { [ids.name]: "Ada", [ids.email]: " ada@example.com ", [ids.age]: 36, [ids.color]: "Red", [ids.tags]: ["Blue", "Green"], [ids.rating]: 4 },
    });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ thankYouMessage: "Thanks a lot!" });

    const stored = await prisma.submission.findFirstOrThrow({ where: { formId: form.id } });
    expect(stored.answers).toEqual({
      [ids.name]: "Ada",
      [ids.email]: "ada@example.com",
      [ids.age]: 36,
      [ids.color]: "Red",
      [ids.tags]: ["Blue", "Green"],
      [ids.rating]: 4,
    });
    const snapshot = stored.fieldsSnapshot as { id: string; label: string; options: string[] | null; order: number }[];
    expect(snapshot.map((field) => field.label)).toEqual(["About you", "Name", "Email", "Age", "Color", "Tags", "Rating", "Notes"]);
    expect(snapshot.map((field) => field.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(snapshot[4]?.options).toEqual(CHOICES);
    expect(snapshot[1]?.options).toBeNull();
  });

  describe("the P2 size guarantee for the largest checkbox forms", () => {
    // 50 options of 200 characters that JSON writes as six bytes each (control characters), all picked.
    const worstOptions = Array.from({ length: 50 }, (_, index) => {
      const first = String.fromCharCode(1 + Math.floor(index / 8));
      const second = String.fromCharCode(1 + (index % 8));
      return `${first}${second}${"\u0001".repeat(198)}`;
    });
    const checkboxField = (label: string): FieldBody => ({ type: "CHECKBOXES", label, required: false, options: worstOptions });

    it("accepts the largest publishable form with every option of every field picked", async () => {
      owner = await createTestUser(prisma, EMAIL_DOMAIN);
      // 34 such fields are the most the publish check allows; each answer is about 60 KB.
      const form = await saveForm(api, owner, await createForm(api, owner), {
        status: "PUBLISHED",
        fields: Array.from({ length: 34 }, (_, index) => checkboxField(`Tags ${index}`)),
      });
      const answers = Object.fromEntries(form.fields.map((field) => [field.id, worstOptions]));
      const body = JSON.stringify({ answers });
      expect(Buffer.byteLength(body)).toBeGreaterThan(1_900_000);
      expect(Buffer.byteLength(body)).toBeLessThanOrEqual(2 * 1024 * 1024);

      const response = await api.post(`/api/public/forms/${form.slug}/submissions`).set("Content-Type", "application/json").send(body);
      expect(response.status).toBe(201);
    });

    it("refuses to publish one field more, instead of publishing a form that could reject a valid answer", async () => {
      owner = await createTestUser(prisma, EMAIL_DOMAIN);
      const draft = await createForm(api, owner);
      const response = await api.put(`/api/forms/${draft.id}`, owner).send(
        updateBodyFor(draft, { status: "PUBLISHED", fields: Array.from({ length: 35 }, (_, index) => checkboxField(`Tags ${index}`)) }),
      );
      expect(response.status).toBe(400);
      expect(response.body.error.details.fields).toContainEqual({ path: "fields", code: "FORM_TOO_LARGE" });
    });
  });

  it("treats a raw __proto__ answer key like any other unknown key and stores nothing", async () => {
    const { form, ids } = await publishedForm();
    const raw = `{"answers":{"${ids.name}":"Ada","__proto__":"x"}}`;
    const response = await api.post(`/api/public/forms/${form.slug}/submissions`).set("Content-Type", "application/json").send(raw);
    expect(response.status).toBe(400);
    expect(response.body.error.details.fields).toEqual([{ path: "answers", code: "FIELD_UNKNOWN" }]);
    expect(await prisma.submission.count({ where: { formId: form.id } })).toBe(0);
  });

  it("keeps the stored snapshot unchanged when the form is edited or a field is deleted later", async () => {
    const { form, ids } = await publishedForm();
    expect((await submit(form.slug, { answers: { [ids.name]: "Ada", [ids.notes]: "hello" } })).status).toBe(201);
    const before = await prisma.submission.findFirstOrThrow({ where: { formId: form.id } });
    await saveForm(api, owner, form, {
      fields: [{ id: ids.name, type: "SHORT_TEXT", label: "Renamed", required: true }],
    });
    const after = await prisma.submission.findFirstOrThrow({ where: { formId: form.id } });
    expect(after.fieldsSnapshot).toEqual(before.fieldsSnapshot);
    expect(after.answers).toEqual(before.answers);
  });

  it("rejects missing required answers, bad values and unknown keys with field issues that do not echo input", async () => {
    const { form, ids } = await publishedForm();
    const missing = await submit(form.slug, { answers: {} });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.fields).toEqual([{ path: `answers.${ids.name}`, code: "FIELD_REQUIRED" }]);

    const bad = await submit(form.slug, {
      answers: { [ids.name]: "Ada", [ids.email]: "not-an-email", [ids.age]: "36", [ids.color]: "Purple", [ids.rating]: 9, [ids.heading]: "x" },
    });
    expect(bad.status).toBe(400);
    // Issues follow the form's field order.
    expect(bad.body.error.details.fields).toEqual([
      { path: `answers.${ids.heading}`, code: "FIELD_INVALID" },
      { path: `answers.${ids.email}`, code: "FIELD_INVALID" },
      { path: `answers.${ids.age}`, code: "FIELD_INVALID" },
      { path: `answers.${ids.color}`, code: "FIELD_INVALID" },
      { path: `answers.${ids.rating}`, code: "FIELD_INVALID" },
    ]);
    expect(JSON.stringify(bad.body)).not.toContain("not-an-email");

    const unknown = await submit(form.slug, { answers: { [ids.name]: "Ada", "secret-key": "v" } });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.details.fields).toEqual([{ path: "answers", code: "FIELD_UNKNOWN" }]);
    expect(JSON.stringify(unknown.body)).not.toContain("secret-key");

    expect(await prisma.submission.count({ where: { formId: form.id } })).toBe(0);
  });

  it("rejects null, a too-long answer, a wrong envelope and unknown top-level keys", async () => {
    const { form, ids } = await publishedForm();
    expect((await submit(form.slug, { answers: { [ids.name]: null } })).status).toBe(400);
    const tooLong = await submit(form.slug, { answers: { [ids.name]: "x".repeat(501) } });
    expect(tooLong.body.error.details.fields).toEqual([{ path: `answers.${ids.name}`, code: "FIELD_TOO_LONG" }]);
    expect((await submit(form.slug, {})).status).toBe(400);
    expect((await submit(form.slug, { answers: [] })).status).toBe(400);
    expect((await submit(form.slug, { answers: { [ids.name]: "Ada" }, extra: true })).status).toBe(400);
  });

  it("answers 404 for a draft and for a missing form, and stores nothing", async () => {
    owner = await createTestUser(prisma, EMAIL_DOMAIN);
    const draft = await createForm(api, owner);
    const forDraft = await submit(draft.slug, { answers: {} });
    const forMissing = await submit("no-such-form-anywhere", { answers: {} });
    expect(forDraft.status).toBe(404);
    expect(forDraft.body).toEqual(forMissing.body);
    expect(await prisma.submission.count({ where: { formId: draft.id } })).toBe(0);
  });

  it("is covered by the Origin and client-header guards", async () => {
    const { form, ids } = await publishedForm();
    const body = { answers: { [ids.name]: "Ada" } };
    const noOrigin = await request(app).post(`/api/public/forms/${form.slug}/submissions`).set("X-Formline-Request", "1").send(body);
    expect(noOrigin.status).toBe(403);
    expect(noOrigin.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
    const noHeader = await request(app).post(`/api/public/forms/${form.slug}/submissions`).set("Origin", env.CLIENT_ORIGIN).send(body);
    expect(noHeader.status).toBe(403);
    expect(noHeader.body.error.code).toBe("CLIENT_HEADER_REQUIRED");
  });

  it("answers 413 above 2 MiB", async () => {
    const { form, ids } = await publishedForm();
    const response = await submit(form.slug, { answers: { [ids.notes]: "x".repeat(2 * 1024 * 1024 + 1024) } });
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("accepts the largest valid submission of a form the publish check allows", async () => {
    owner = await createTestUser(prisma, EMAIL_DOMAIN);
    const draft = await createForm(api, owner);
    const form = await saveForm(api, owner, draft, {
      status: "PUBLISHED",
      fields: Array.from({ length: 50 }, (_, i) => ({ type: "LONG_TEXT", label: `Q${i}`, required: false })),
    });
    // Worst case for JSON: every character escapes to six bytes (\u0001).
    const answers = Object.fromEntries(form.fields.map((field) => [field.id, "\u0001".repeat(5000)]));
    const response = await submit(form.slug, { answers });
    expect(response.status).toBe(201);
  });

  it("re-checks PUBLISHED after the form lock: a submission that waited for an unpublishing PUT is refused", async () => {
    const { form, ids } = await publishedForm();
    const side = createSideClient();
    await side.connect();
    try {
      await side.query("BEGIN");
      await side.query(`SELECT "id" FROM "Form" WHERE "id" = $1::uuid FOR UPDATE`, [form.id]);
      const pending = submit(form.slug, { answers: { [ids.name]: "Late" } }).then((r) => r);
      // Fails unless the submission's own FOR SHARE statement is blocked by this transaction.
      await waitUntilBlockedBy(side, "FOR SHARE");
      await side.query(`UPDATE "Form" SET "status" = 'DRAFT' WHERE "id" = $1::uuid`, [form.id]);
      await side.query("COMMIT");
      const response = await pending;
      expect(response.status).toBe(404);
      expect(await prisma.submission.count({ where: { formId: form.id } })).toBe(0);
    } finally {
      await side.end();
    }
  });
});

describe("public rate limits", () => {
  it("limits GET and POST per IP with 429 RATE_LIMITED and Retry-After", async () => {
    const { form, ids } = await publishedForm();
    const limited = apiClient(makeApp({ publicRateLimits: { getLimit: 2, postLimit: 2 } }), env);
    expect((await limited.get(`/api/public/forms/${form.slug}`)).status).toBe(200);
    expect((await limited.get(`/api/public/forms/${form.slug}`)).status).toBe(200);
    const blockedGet = await limited.get(`/api/public/forms/${form.slug}`);
    expect(blockedGet.status).toBe(429);
    expect(blockedGet.body.error.code).toBe("RATE_LIMITED");
    expect(blockedGet.headers["retry-after"]).toBeDefined();

    const body = { answers: { [ids.name]: "Ada" } };
    expect((await limited.post(`/api/public/forms/${form.slug}/submissions`).send(body)).status).toBe(201);
    expect((await limited.post(`/api/public/forms/${form.slug}/submissions`).send(body)).status).toBe(201);
    expect((await limited.post(`/api/public/forms/${form.slug}/submissions`).send(body)).status).toBe(429);
  });

  it("refuses a flood before parsing its body: a malformed body gets 429, not 400, once over the limit", async () => {
    const { form } = await publishedForm();
    const limited = apiClient(makeApp({ publicRateLimits: { postLimit: 1 } }), env);
    const path = `/api/public/forms/${form.slug}/submissions`;
    const malformed = (): request.Test => limited.post(path).set("Content-Type", "application/json").send("{not json");
    expect((await malformed()).status).toBe(400);
    expect((await malformed()).status).toBe(429);
  });
});
