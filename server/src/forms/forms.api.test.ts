import { randomUUID } from "node:crypto";
import type { Express } from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp, type AppOptions } from "../app.js";
import { createPrismaClient } from "../db.js";
import { runSeed } from "../seed/run-seed.js";
import {
  apiClient,
  createForm,
  createTestUser,
  saveForm,
  textField,
  uniqueTitle,
  updateBody,
  type ApiClient,
  type SavedForm,
  type TestUser,
} from "../testing/api-harness.js";
import { waitUntilBlockedBy } from "../testing/lock-wait.js";
import { createSideClient } from "../testing/seed-harness.js";
import { readTestEnv } from "../testing/test-database.js";
import { DEMO_EMAIL } from "../seed/fixtures.js";
import { hashSessionToken, generateSessionToken, newSessionTimes } from "../auth/session.js";

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const EMAIL_DOMAIN = "@forms-api-test.example";

function makeApp(options: Partial<AppOptions> = {}): Express {
  return createApp(prisma, env, { dummyHash: "unused-dummy-hash", ...options });
}

let app: Express;
let api: ApiClient;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  await prisma.$connect();
  app = makeApp();
  api = apiClient(app, env);
});

afterEach(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: EMAIL_DOMAIN } } });
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: DEMO_EMAIL } });
  await prisma.$disconnect();
});

async function twoUsers(): Promise<void> {
  alice = await createTestUser(prisma, EMAIL_DOMAIN);
  bob = await createTestUser(prisma, EMAIL_DOMAIN);
}

describe("access", () => {
  it("requires a session on every route", async () => {
    const id = randomUUID();
    expect((await api.get("/api/forms")).status).toBe(401);
    expect((await api.post("/api/forms")).status).toBe(401);
    expect((await api.get(`/api/forms/${id}`)).status).toBe(401);
    expect((await api.put(`/api/forms/${id}`).send({})).status).toBe(401);
    expect((await api.delete(`/api/forms/${id}`)).status).toBe(401);
    expect((await api.post(`/api/forms/${id}/duplicate`)).status).toBe(401);
  });

  it("rejects a state-changing request without the Origin header", async () => {
    await twoUsers();
    const response = await request(app).post("/api/forms").set("Cookie", alice.cookie).set("X-Formline-Request", "1");
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
  });
});

describe("POST /api/forms", () => {
  it("creates a blank form with no body", async () => {
    await twoUsers();
    const response = await api.post("/api/forms", alice);
    expect(response.status).toBe(201);
    const form = (response.body as { form: SavedForm }).form;
    expect(form).toMatchObject({
      title: "Untitled form",
      description: null,
      status: "DRAFT",
      thankYouMessage: "Thanks for your response.",
      isCanonical: false,
      fields: [],
    });
    expect(form.slug).toMatch(/^untitled-form(-[a-z0-9]{4})?$/u);
    expect(typeof form.updatedAt).toBe("string");
  });

  it("derives the slug from an optional title", async () => {
    await twoUsers();
    const title = uniqueTitle("Customer Feedback");
    const form = await createForm(api, alice, title);
    expect(form.title).toBe(title);
    expect(form.slug).toBe(`customer-feedback-${title.slice("Customer Feedback ".length)}`);
  });

  it.each([
    ["an empty title", { title: "" }],
    ["a whitespace title", { title: "   " }],
    ["a title over 200 characters", { title: "x".repeat(201) }],
    ["an unknown key", { title: "ok", extra: 1 }],
    ["a non-string title", { title: 5 }],
  ])("rejects %s", async (_name, body) => {
    await twoUsers();
    const response = await api.post("/api/forms", alice).send(body);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("never gives a reserved canonical slug to an ordinary form", async () => {
    await twoUsers();
    const form = await createForm(api, alice, "Beta Waitlist");
    expect(form.slug).not.toBe("beta-waitlist");
    expect(form.slug).toMatch(/^beta-waitlist-[a-z0-9]{4}$/u);
    expect(form.isCanonical).toBe(false);
  });

  it("retries a taken slug with a suffix and gives up after 8 retries with a 500", async () => {
    await twoUsers();
    const forced = makeApp({ slugSuffix: () => "aaaa" });
    const forcedApi = apiClient(forced, env);
    const title = uniqueTitle("Collide");

    const first = await forcedApi.post("/api/forms", alice).send({ title });
    const second = await forcedApi.post("/api/forms", alice).send({ title });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.form.slug).toBe(`${first.body.form.slug}-aaaa`);

    const third = await forcedApi.post("/api/forms", alice).send({ title });
    expect(third.status).toBe(500);
    expect(third.body.error.code).toBe("INTERNAL_ERROR");
  });

  it("gives two simultaneous creates with the same title different slugs", async () => {
    await twoUsers();
    const title = uniqueTitle("Race");
    const [a, b] = await Promise.all([
      api.post("/api/forms", alice).send({ title }),
      api.post("/api/forms", bob).send({ title }),
    ]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.form.slug).not.toBe(b.body.form.slug);
  });
});

describe("GET /api/forms and /api/forms/:id", () => {
  it("lists only the caller's forms with response counts and no fields", async () => {
    await twoUsers();
    const mine = await createForm(api, alice);
    await createForm(api, bob);
    const response = await api.get("/api/forms", alice);
    expect(response.status).toBe(200);
    const forms = response.body.forms as { id: string; responseCount: number; fields?: unknown }[];
    expect(forms.map((form) => form.id)).toEqual([mine.id]);
    expect(forms[0]?.responseCount).toBe(0);
    expect(forms[0]?.fields).toBeUndefined();
  });

  it("returns an owned form with its ordered fields", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const saved = await saveForm(api, alice, form, {
      fields: [textField("First"), { type: "RATING", label: "Second", required: true }],
    });
    const response = await api.get(`/api/forms/${form.id}`, alice);
    expect(response.status).toBe(200);
    expect(response.body.form.fields.map((field: { label: string; order: number }) => [field.label, field.order])).toEqual([
      ["First", 0],
      ["Second", 1],
    ]);
    expect(response.body.form.updatedAt).toBe(saved.updatedAt);
  });

  it("answers 404 for a missing form, another user's form and a malformed id, all alike", async () => {
    await twoUsers();
    const theirs = await createForm(api, bob);
    const responses = await Promise.all([
      api.get(`/api/forms/${randomUUID()}`, alice),
      api.get(`/api/forms/${theirs.id}`, alice),
      api.get("/api/forms/not-a-uuid", alice),
      api.get("/api/forms/%E0%A4%A", alice),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual(responses[0]?.body);
      expect(response.body.error.code).toBe("NOT_FOUND");
    }
  });
});

describe("PUT /api/forms/:id", () => {
  it("saves fields in order, assigns ids to new fields and returns the new updatedAt", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const response = await api.put(`/api/forms/${form.id}`, alice).send(
      updateBody(form, {
        description: "About this form",
        thankYouMessage: "Thank you!",
        fields: [
          textField("Name", { placeholder: "Your name", required: true }),
          { type: "DROPDOWN", label: "Color", required: false, options: ["Red", "Blue"] },
          { type: "HEADING", label: "Section", required: false },
        ],
      }),
    );
    expect(response.status).toBe(200);
    const saved = response.body.form as SavedForm;
    expect(saved.description).toBe("About this form");
    expect(saved.thankYouMessage).toBe("Thank you!");
    expect(saved.fields.map((field) => [field.label, field.order, field.options])).toEqual([
      ["Name", 0, null],
      ["Color", 1, ["Red", "Blue"]],
      ["Section", 2, null],
    ]);
    for (const field of saved.fields) {
      expect(field.id).toMatch(/^[0-9a-f-]{36}$/u);
    }
    expect(new Date(saved.updatedAt).getTime()).toBeGreaterThan(new Date(form.updatedAt).getTime());
  });

  it("keeps existing field ids across a reorder, edit and removal", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const v1 = await saveForm(api, alice, form, { fields: [textField("A"), textField("B"), textField("C")] });
    const [a, b, c] = v1.fields;
    const v2 = await saveForm(api, alice, v1, {
      fields: [
        { id: c?.id, type: "SHORT_TEXT", label: "C renamed", required: false },
        { id: a?.id, type: "SHORT_TEXT", label: "A", required: false },
        textField("New"),
      ],
    });
    expect(v2.fields.map((field) => field.label)).toEqual(["C renamed", "A", "New"]);
    expect(v2.fields[0]?.id).toBe(c?.id);
    expect(v2.fields[1]?.id).toBe(a?.id);
    expect(await prisma.formField.count({ where: { id: b?.id } })).toBe(0);
  });

  it("increases updatedAt strictly on every save, even if the clock does not move forward", async () => {
    await twoUsers();
    const past = makeApp({ now: () => new Date(Date.now() - 60 * 60 * 1000) });
    const pastApi = apiClient(past, env);
    const form = await createForm(pastApi, alice);
    const first = await pastApi.put(`/api/forms/${form.id}`, alice).send(updateBody(form));
    expect(first.status).toBe(200);
    const second = await pastApi.put(`/api/forms/${form.id}`, alice).send(updateBody(first.body.form));
    expect(second.status).toBe(200);
    const times = [form.updatedAt, first.body.form.updatedAt, second.body.form.updatedAt].map((value) => new Date(value).getTime());
    expect(times[1]).toBe((times[0] ?? 0) + 1);
    expect(times[2]).toBe((times[1] ?? 0) + 1);
  });

  it("answers 409 FORM_CONFLICT for a stale updatedAt and changes nothing", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    await saveForm(api, alice, form, { title: "Newer title" });
    const stale = await api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { title: "Stale write" }));
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("FORM_CONFLICT");
    const current = await api.get(`/api/forms/${form.id}`, alice);
    expect(current.body.form.title).toBe("Newer title");
  });

  it("answers 404, never 409, to another user's form even with a stale updatedAt", async () => {
    await twoUsers();
    const theirs = await createForm(api, bob);
    await saveForm(api, bob, theirs, { title: "Changed" });
    const response = await api.put(`/api/forms/${theirs.id}`, alice).send(updateBody(theirs));
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("lets only one of two simultaneous saves with the same updatedAt win", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const results = await Promise.all([
      api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { title: "One" })),
      api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { title: "Two" })),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  });

  it("requires updatedAt", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const rest = updateBody(form);
    delete rest["updatedAt"];
    const response = await api.put(`/api/forms/${form.id}`, alice).send(rest);
    expect(response.status).toBe(400);
    expect(response.body.error.details.fields).toContainEqual({ path: "updatedAt", code: "FIELD_INVALID" });
  });

  it("rejects an unknown, foreign, duplicate or client-chosen field id", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const other = await createForm(api, alice);
    const saved = await saveForm(api, alice, form, { fields: [textField("A")] });
    const otherSaved = await saveForm(api, alice, other, { fields: [textField("Z")] });
    const mine = saved.fields[0]?.id;

    const unknown = await api.put(`/api/forms/${form.id}`, alice).send(
      updateBody(saved, { fields: [{ id: randomUUID(), type: "SHORT_TEXT", label: "x", required: false }] }),
    );
    const foreign = await api.put(`/api/forms/${form.id}`, alice).send(
      updateBody(saved, { fields: [{ id: otherSaved.fields[0]?.id, type: "SHORT_TEXT", label: "x", required: false }] }),
    );
    const duplicate = await api.put(`/api/forms/${form.id}`, alice).send(
      updateBody(saved, {
        fields: [
          { id: mine, type: "SHORT_TEXT", label: "x", required: false },
          { id: mine, type: "SHORT_TEXT", label: "y", required: false },
        ],
      }),
    );
    for (const response of [unknown, foreign, duplicate]) {
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_FAILED");
    }
    expect((await api.get(`/api/forms/${form.id}`, alice)).body.form.fields).toHaveLength(1);
  });

  it.each([
    ["options on a text field", { type: "SHORT_TEXT", label: "x", required: false, options: ["a"] }],
    ["a placeholder on a rating", { type: "RATING", label: "x", required: false, placeholder: "hint" }],
    ["a placeholder on a choice field", { type: "DROPDOWN", label: "x", required: false, placeholder: "hint", options: ["a"] }],
    ["a required heading", { type: "HEADING", label: "x", required: true }],
    ["a heading placeholder", { type: "HEADING", label: "x", required: false, placeholder: "hint" }],
    ["an unknown type", { type: "TOGGLE", label: "x", required: false }],
    ["an unknown key", { type: "SHORT_TEXT", label: "x", required: false, order: 3 }],
    ["a label over 300 characters", { type: "SHORT_TEXT", label: "x".repeat(301), required: false }],
    ["a placeholder over 200 characters", { type: "SHORT_TEXT", label: "x", required: false, placeholder: "p".repeat(201) }],
    ["more than 50 options", { type: "DROPDOWN", label: "x", required: false, options: Array.from({ length: 51 }, (_, i) => `o${i}`) }],
    ["an option over 200 characters", { type: "DROPDOWN", label: "x", required: false, options: ["o".repeat(201)] }],
  ])("rejects %s", async (_name, fieldBody) => {
    await twoUsers();
    const form = await createForm(api, alice);
    const response = await api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { fields: [fieldBody] }));
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("rejects more than 50 fields and over-long text", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const tooMany = Array.from({ length: 51 }, (_, i) => textField(`F${i}`));
    expect((await api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { fields: tooMany }))).status).toBe(400);
    expect((await api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { title: "x".repeat(201) }))).status).toBe(400);
    expect((await api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { description: "x".repeat(2001) }))).status).toBe(400);
    expect((await api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { thankYouMessage: "x".repeat(2001) }))).status).toBe(400);
  });

  it("normalizes an empty placeholder to null and stores a choice field's missing options as an empty list", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const saved = await saveForm(api, alice, form, {
      fields: [textField("T", { placeholder: "" }), { type: "CHECKBOXES", label: "C", required: false }],
    });
    expect(saved.fields[0]?.placeholder).toBeNull();
    expect(saved.fields[1]?.options).toEqual([]);
  });

  it("answers 413 above the 4 MiB limit", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const response = await api
      .put(`/api/forms/${form.id}`, alice)
      .send(updateBody(form, { description: "x".repeat(4 * 1024 * 1024 + 1024) }));
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  describe("publishing", () => {
    it("refuses to publish a form without fields", async () => {
      await twoUsers();
      const form = await createForm(api, alice);
      const response = await api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { status: "PUBLISHED" }));
      expect(response.status).toBe(400);
      expect(response.body.error.details.fields).toContainEqual({ path: "fields", code: "FORM_EMPTY" });
    });

    it("refuses a blank label, a choice field without options, a blank option and a duplicate option", async () => {
      await twoUsers();
      const form = await createForm(api, alice);
      const response = await api.put(`/api/forms/${form.id}`, alice).send(
        updateBody(form, {
          status: "PUBLISHED",
          fields: [
            textField("  "),
            { type: "DROPDOWN", label: "NoOptions", required: false, options: [] },
            { type: "CHECKBOXES", label: "Blank", required: false, options: ["A", ""] },
            { type: "MULTIPLE_CHOICE", label: "Dup", required: false, options: ["A", "A"] },
          ],
        }),
      );
      expect(response.status).toBe(400);
      expect(response.body.error.details.fields).toEqual([
        { path: "fields.0.label", code: "FIELD_REQUIRED" },
        { path: "fields.1.options", code: "FIELD_REQUIRED" },
        { path: "fields.2.options.1", code: "FIELD_REQUIRED" },
        { path: "fields.3.options.1", code: "FIELD_DUPLICATE" },
      ]);
    });

    it("saves a draft with the same problems", async () => {
      await twoUsers();
      const form = await createForm(api, alice);
      const saved = await saveForm(api, alice, form, { fields: [textField("")] });
      expect(saved.status).toBe("DRAFT");
    });

    it("saves a draft with an empty option, which is how every new choice block starts", async () => {
      await twoUsers();
      const form = await createForm(api, alice);
      const saved = await saveForm(api, alice, form, {
        fields: [{ type: "DROPDOWN", label: "", required: false, options: [""] }, { type: "CHECKBOXES", label: "Tags", required: false, options: ["a", ""] }],
      });
      expect(saved.fields.map((field) => field.options)).toEqual([[""], ["a", ""]]);
    });

    it("answers 404 for a missing or foreign form whatever its publish or duplicate-id problems, and 409 before 400 on an owned one", async () => {
      await twoUsers();
      const theirs = await createForm(api, bob);
      const invalid = { status: "PUBLISHED", fields: [textField("")] };
      const repeated = randomUUID();
      const duplicateIds = { fields: [{ id: repeated, type: "SHORT_TEXT", label: "x", required: false }, { id: repeated, type: "SHORT_TEXT", label: "y", required: false }] };
      // The same body on a form the caller owns is refused for exactly this reason, so the 404s below prove the order.
      const own = await createForm(api, alice);
      const owned = await api.put(`/api/forms/${own.id}`, alice).send(updateBody(own, duplicateIds));
      expect(owned.status).toBe(400);
      expect(owned.body.error.details.fields).toContainEqual({ path: "fields.1.id", code: "FIELD_DUPLICATE" });

      for (const changes of [invalid, duplicateIds]) {
        const foreign = await api.put(`/api/forms/${theirs.id}`, alice).send(updateBody(theirs, changes));
        const missing = await api.put(`/api/forms/${randomUUID()}`, alice).send(updateBody(theirs, changes));
        expect(foreign.status).toBe(404);
        expect(missing.status).toBe(404);
        expect(foreign.body).toEqual(missing.body);
      }

      const mine = await createForm(api, alice);
      const stale = await saveForm(api, alice, mine, { title: "Moved on" });
      const response = await api.put(`/api/forms/${mine.id}`, alice).send(updateBody(mine, invalid));
      expect(mine.updatedAt).not.toBe(stale.updatedAt);
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("FORM_CONFLICT");
    });

    it("checks every save of a form that stays published", async () => {
      await twoUsers();
      const form = await createForm(api, alice);
      const published = await saveForm(api, alice, form, { status: "PUBLISHED", fields: [textField("Name")] });
      const broken = await api.put(`/api/forms/${form.id}`, alice).send(
        updateBody(published, { fields: [{ id: published.fields[0]?.id, type: "SHORT_TEXT", label: "", required: false }] }),
      );
      expect(broken.status).toBe(400);
      expect((await api.get(`/api/forms/${form.id}`, alice)).body.form.fields[0].label).toBe("Name");
    });

    it("refuses to publish a form whose worst-case submission is larger than the public limit", async () => {
      await twoUsers();
      const form = await createForm(api, alice);
      const heavy = Array.from({ length: 50 }, (_, i) => ({
        type: "CHECKBOXES",
        label: `Heavy ${i}`,
        required: false,
        options: Array.from({ length: 50 }, (_o, j) => `${j}`.padEnd(200, "x")),
      }));
      const draft = await api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { fields: heavy }));
      expect(draft.status).toBe(200);
      const publish = await api.put(`/api/forms/${form.id}`, alice).send(updateBody(draft.body.form, { status: "PUBLISHED" }));
      expect(publish.status).toBe(400);
      expect(publish.body.error.details.fields).toContainEqual({ path: "fields", code: "FORM_TOO_LARGE" });
    });
  });
});

describe("POST /api/forms/:id/duplicate", () => {
  it("copies the form as a draft with new ids and its own slug", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const source = await saveForm(api, alice, form, {
      description: "Desc",
      thankYouMessage: "Bye",
      status: "PUBLISHED",
      fields: [textField("Name", { required: true }), { type: "RATING", label: "Rate", required: false }],
    });
    const response = await api.post(`/api/forms/${form.id}/duplicate`, alice);
    expect(response.status).toBe(201);
    const copy = response.body.form as SavedForm;
    expect(copy.id).not.toBe(source.id);
    expect(copy.title).toBe(`Copy of ${source.title}`);
    expect(copy.status).toBe("DRAFT");
    expect(copy.isCanonical).toBe(false);
    expect(copy.slug).not.toBe(source.slug);
    expect(copy.description).toBe("Desc");
    expect(copy.thankYouMessage).toBe("Bye");
    expect(copy.fields.map((field) => [field.label, field.required, field.order])).toEqual([
      ["Name", true, 0],
      ["Rate", false, 1],
    ]);
    const sourceIds = new Set(source.fields.map((field) => field.id));
    for (const field of copy.fields) {
      expect(sourceIds.has(field.id)).toBe(false);
    }
  });

  it("cuts a long title to 200 characters", async () => {
    await twoUsers();
    const form = await createForm(api, alice, "L".repeat(200));
    const response = await api.post(`/api/forms/${form.id}/duplicate`, alice);
    expect(response.status).toBe(201);
    expect(response.body.form.title).toHaveLength(200);
    expect(response.body.form.title.startsWith("Copy of L")).toBe(true);
  });

  it("answers 404 for a missing, malformed or another user's form", async () => {
    await twoUsers();
    const theirs = await createForm(api, bob);
    for (const id of [randomUUID(), "nope", theirs.id]) {
      const response = await api.post(`/api/forms/${id}/duplicate`, alice);
      expect(response.status).toBe(404);
    }
  });
});

describe("DELETE /api/forms/:id", () => {
  it("deletes an owned form, cascades its fields and keeps the FormSlug row", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const saved = await saveForm(api, alice, form, { fields: [textField("A")] });
    const response = await api.delete(`/api/forms/${form.id}`, alice);
    expect(response.status).toBe(204);
    expect((await api.get(`/api/forms/${form.id}`, alice)).status).toBe(404);
    expect(await prisma.formField.count({ where: { id: saved.fields[0]?.id } })).toBe(0);
    expect(await prisma.formSlug.count({ where: { slug: form.slug } })).toBe(1);
  });

  it("answers 404 for a missing, malformed or another user's form and leaves the other form alone", async () => {
    await twoUsers();
    const theirs = await createForm(api, bob);
    for (const id of [randomUUID(), "nope", theirs.id]) {
      expect((await api.delete(`/api/forms/${id}`, alice)).status).toBe(404);
    }
    expect((await api.get(`/api/forms/${theirs.id}`, bob)).status).toBe(200);
  });
});

describe("canonical forms", () => {
  let demo: TestUser;
  let canonical: SavedForm;

  beforeAll(async () => {
    await runSeed(prisma);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: DEMO_EMAIL }, select: { id: true } });
    const token = generateSessionToken();
    await prisma.session.create({ data: { userId: user.id, tokenHash: hashSessionToken(token), ...newSessionTimes(new Date()) } });
    demo = { id: user.id, cookie: `formline_session=${token}` };
    const row = await prisma.form.findFirstOrThrow({ where: { formSlug: { slug: "beta-waitlist" } }, select: { id: true } });
    const response = await api.get(`/api/forms/${row.id}`, demo);
    canonical = (response.body as { form: SavedForm }).form;
  });

  it("is reported as canonical and published", () => {
    expect(canonical.isCanonical).toBe(true);
    expect(canonical.status).toBe("PUBLISHED");
  });

  it("refuses unpublish and delete with 403 CANONICAL_FORM_PROTECTED for the owner", async () => {
    const unpublish = await api.put(`/api/forms/${canonical.id}`, demo).send(updateBody(canonical, { status: "DRAFT" }));
    expect(unpublish.status).toBe(403);
    expect(unpublish.body.error.code).toBe("CANONICAL_FORM_PROTECTED");
    const remove = await api.delete(`/api/forms/${canonical.id}`, demo);
    expect(remove.status).toBe(403);
    expect(remove.body.error.code).toBe("CANONICAL_FORM_PROTECTED");
  });

  it("stays editable while published", async () => {
    const response = await api.put(`/api/forms/${canonical.id}`, demo).send(updateBody(canonical));
    expect(response.status).toBe(200);
    canonical = response.body.form as SavedForm;
    expect(canonical.status).toBe("PUBLISHED");
  });

  it("does not reveal itself to another user: 404, the same as a missing form", async () => {
    await twoUsers();
    const asStranger = await api.delete(`/api/forms/${canonical.id}`, alice);
    const missing = await api.delete(`/api/forms/${randomUUID()}`, alice);
    expect(asStranger.status).toBe(404);
    expect(asStranger.body).toEqual(missing.body);
    const strangerPut = await api.put(`/api/forms/${canonical.id}`, alice).send(updateBody(canonical, { status: "DRAFT" }));
    expect(strangerPut.status).toBe(404);
  });

  it("is duplicated as an ordinary, unprotected draft", async () => {
    const response = await api.post(`/api/forms/${canonical.id}/duplicate`, demo);
    expect(response.status).toBe(201);
    expect(response.body.form.isCanonical).toBe(false);
    expect(response.body.form.status).toBe("DRAFT");
    expect((await api.delete(`/api/forms/${response.body.form.id}`, demo)).status).toBe(204);
  });
});

describe("the form row lock", () => {
  it("makes a PUT wait behind a transaction that holds FOR SHARE on the form, then succeed", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const side = createSideClient();
    await side.connect();
    try {
      await side.query("BEGIN");
      await side.query(`SELECT "id" FROM "Form" WHERE "id" = $1::uuid FOR SHARE`, [form.id]);
      const pending = api.put(`/api/forms/${form.id}`, alice).send(updateBody(form, { title: "After the share lock" })).then((r) => r);
      // Fails unless the PUT's own FOR UPDATE statement is blocked by this transaction.
      await waitUntilBlockedBy(side, "FOR UPDATE");
      await side.query("COMMIT");
      const response = await pending;
      expect(response.status).toBe(200);
      expect(response.body.form.title).toBe("After the share lock");
    } finally {
      await side.end();
    }
  });

  it("does not make a non-owner wait behind the owner's lock: the single statement finds no row", async () => {
    await twoUsers();
    const form = await createForm(api, alice);
    const side = createSideClient();
    await side.connect();
    try {
      await side.query("BEGIN");
      await side.query(`SELECT "id" FROM "Form" WHERE "id" = $1::uuid FOR UPDATE`, [form.id]);
      const started = Date.now();
      const response = await api.put(`/api/forms/${form.id}`, bob).send(updateBody(form));
      expect(response.status).toBe(404);
      expect(Date.now() - started).toBeLessThan(3000);
      await side.query("ROLLBACK");
    } finally {
      await side.end();
    }
  });
});
