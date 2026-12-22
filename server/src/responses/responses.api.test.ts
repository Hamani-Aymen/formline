import { randomUUID } from "node:crypto";
import type { Express } from "express";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createPrismaClient } from "../db.js";
import {
  apiClient,
  createForm,
  createTestUser,
  saveForm,
  textField,
  type ApiClient,
  type FieldBody,
  type SavedForm,
  type TestUser,
} from "../testing/api-harness.js";
import { readTestEnv } from "../testing/test-database.js";

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const EMAIL_DOMAIN = "@responses-api-test.example";

let app: Express;
let api: ApiClient;
let owner: TestUser;
let stranger: TestUser;

beforeAll(async () => {
  await prisma.$connect();
  app = createApp(prisma, env, {
    dummyHash: "unused-dummy-hash",
    publicRateLimits: { getLimit: 100_000, postLimit: 100_000 },
  });
  api = apiClient(app, env);
});

afterEach(async () => {
  await prisma.user.deleteMany({ where: { email: { endsWith: EMAIL_DOMAIN } } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function startForm(fields: FieldBody[]): Promise<SavedForm> {
  owner = await createTestUser(prisma, EMAIL_DOMAIN);
  stranger = await createTestUser(prisma, EMAIL_DOMAIN);
  const draft = await createForm(api, owner);
  return saveForm(api, owner, draft, { status: "PUBLISHED", fields });
}

async function submitAnswers(form: SavedForm, answers: Record<string, unknown>): Promise<void> {
  const response = await api.post(`/api/public/forms/${form.slug}/submissions`).send({ answers });
  expect(response.status).toBe(201);
}

function listPath(form: SavedForm, query = ""): string {
  return `/api/forms/${form.id}/submissions${query}`;
}

function csvLines(text: string): string[] {
  return text.replace(/^\uFEFF/u, "").split("\r\n");
}

describe("GET /api/forms/:id/submissions", () => {
  it("returns an empty list with the columns of the current fields", async () => {
    const form = await startForm([textField("Name"), { type: "HEADING", label: "Part 2", required: false }, { type: "RATING", label: "Score", required: false }]);
    const response = await api.get(listPath(form), owner);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      columns: [
        { header: "Name", type: "SHORT_TEXT" },
        { header: "Score", type: "RATING" },
      ],
      rows: [],
      total: 0,
      page: 1,
      pageSize: 25,
      lastSubmittedAt: null,
    });
  });

  it("lists rows newest first with typed values, a total and the last submission time", async () => {
    const form = await startForm([
      textField("Name"),
      { type: "CHECKBOXES", label: "Tags", required: false, options: ["a", "b"] },
      { type: "NUMBER", label: "Age", required: false },
    ]);
    const [name, tags, age] = form.fields.map((field) => field.id) as [string, string, string];
    await submitAnswers(form, { [name]: "First", [age]: 1 });
    await submitAnswers(form, { [name]: "Second", [tags]: ["a", "b"] });
    await submitAnswers(form, { [name]: "Third" });

    const response = await api.get(listPath(form), owner);
    expect(response.body.total).toBe(3);
    expect(response.body.rows.map((row: { values: unknown[] }) => row.values)).toEqual([
      ["Third", null, null],
      ["Second", ["a", "b"], null],
      ["First", null, 1],
    ]);
    const times = response.body.rows.map((row: { submittedAt: string }) => new Date(row.submittedAt).getTime());
    expect(times).toEqual([...times].sort((x, y) => y - x));
    expect(response.body.lastSubmittedAt).toBe(response.body.rows[0].submittedAt);
  });

  it("paginates and keeps the same columns on every page", async () => {
    const form = await startForm([textField("Name")]);
    const id = form.fields[0]?.id ?? "";
    for (const name of ["a", "b", "c", "d", "e"]) {
      await submitAnswers(form, { [id]: name });
    }
    const first = await api.get(listPath(form, "?page=1&pageSize=2"), owner);
    const second = await api.get(listPath(form, "?page=2&pageSize=2"), owner);
    const third = await api.get(listPath(form, "?page=3&pageSize=2"), owner);
    const beyond = await api.get(listPath(form, "?page=9&pageSize=2"), owner);
    const values = [first, second, third].map((r) => r.body.rows.map((row: { values: string[] }) => row.values[0]));
    expect(values).toEqual([["e", "d"], ["c", "b"], ["a"]]);
    expect(first.body).toMatchObject({ total: 5, page: 1, pageSize: 2 });
    expect(second.body.columns).toEqual(first.body.columns);
    expect(beyond.body.rows).toEqual([]);
    expect(beyond.body.columns).toEqual(first.body.columns);
  });

  it.each([
    "?page=0",
    "?page=-1",
    "?page=1.5",
    "?page=abc",
    "?page=",
    "?page=1&page=2",
    "?pageSize=0",
    "?pageSize=101",
    "?pageSize=-5",
    "?pageSize=1e2",
    "?page=2147483648",
    "?page=99999999999999999999",
    "?page=2147483647&pageSize=100",
  ])("rejects the query %s", async (query) => {
    const form = await startForm([textField("Name")]);
    const response = await api.get(listPath(form, query), owner);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("accepts the largest page size", async () => {
    const form = await startForm([textField("Name")]);
    expect((await api.get(listPath(form, "?pageSize=100"), owner)).status).toBe(200);
  });

  it("keeps old answers visible after a rename or a deletion, as extra columns after the current ones", async () => {
    const form = await startForm([textField("Name"), textField("Nickname"), { type: "HEADING", label: "Old heading", required: false }]);
    const [name, nick] = form.fields.map((field) => field.id) as [string, string];
    await submitAnswers(form, { [name]: "Ada", [nick]: "Countess" });
    const renamed = await saveForm(api, owner, form, {
      fields: [
        { id: name, type: "SHORT_TEXT", label: "Full name", required: false },
        textField("Brand new"),
      ],
    });
    const newName = renamed.fields[0]?.id ?? "";
    expect(newName).toBe(name);
    await submitAnswers(renamed, { [name]: "Bo" });

    const response = await api.get(listPath(renamed), owner);
    expect(response.body.columns.map((column: { header: string }) => column.header)).toEqual(["Full name", "Brand new", "Name", "Nickname"]);
    expect(response.body.rows.map((row: { values: unknown[] }) => row.values)).toEqual([
      ["Bo", null, null, null],
      [null, null, "Ada", "Countess"],
    ]);
  });

  it("suffixes repeated headers", async () => {
    const form = await startForm([textField("Same"), textField("Same")]);
    const response = await api.get(listPath(form), owner);
    expect(response.body.columns.map((column: { header: string }) => column.header)).toEqual(["Same", "Same (2)"]);
  });

  it("answers 404 for a missing, malformed or another user's form", async () => {
    const form = await startForm([textField("Name")]);
    for (const id of [randomUUID(), "nope", "%E0%A4%A"]) {
      expect((await api.get(`/api/forms/${id}/submissions`, owner)).status).toBe(404);
    }
    const asStranger = await api.get(listPath(form), stranger);
    expect(asStranger.status).toBe(404);
    expect(asStranger.body.error.code).toBe("NOT_FOUND");
    expect((await api.get(listPath(form))).status).toBe(401);
  });
});

describe("GET /api/forms/:id/submissions/export.csv", () => {
  it("downloads a UTF-8 CSV with a BOM, CRLF, neutralized formulas and joined checkboxes", async () => {
    const form = await startForm([
      textField("Name"),
      { type: "CHECKBOXES", label: "=Tags", required: false, options: ["x,y", "z"] },
      { type: "NUMBER", label: "Delta", required: false },
    ]);
    const [name, tags, delta] = form.fields.map((field) => field.id) as [string, string, string];
    await submitAnswers(form, { [name]: "=1+1", [tags]: ["x,y", "z"], [delta]: -5 });
    await submitAnswers(form, { [name]: 'He said "hi"' });

    const response = await api.get(`/api/forms/${form.id}/submissions/export.csv`, owner).buffer(true).parse((res, callback) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => callback(null, Buffer.concat(chunks)));
    });
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(response.headers["content-disposition"]).toBe(`attachment; filename="${form.slug}-responses.csv"`);
    const raw = response.body as Buffer;
    expect(raw.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true);
    const lines = csvLines(raw.toString("utf8"));
    expect(lines[0]).toBe("Submitted at,Name,'=Tags,Delta");
    expect(lines[1]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z,"He said ""hi""",,$/u);
    expect(lines[2]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z,'=1\+1,"x,y, z",-5$/u);
    expect(lines[3]).toBe("");
  });

  it("is only the header for a form without responses", async () => {
    const form = await startForm([textField("Name")]);
    const response = await api.get(`/api/forms/${form.id}/submissions/export.csv`, owner);
    expect(response.status).toBe(200);
    expect(csvLines(response.text)).toEqual(["Submitted at,Name", ""]);
  });

  it("answers 404 for a missing, malformed or another user's form", async () => {
    const form = await startForm([textField("Name")]);
    for (const id of [randomUUID(), "nope"]) {
      expect((await api.get(`/api/forms/${id}/submissions/export.csv`, owner)).status).toBe(404);
    }
    expect((await api.get(`/api/forms/${form.id}/submissions/export.csv`, stranger)).status).toBe(404);
    expect((await api.get(`/api/forms/${form.id}/submissions/export.csv`)).status).toBe(401);
  });

  it("exports every submission, not just one page", async () => {
    const form = await startForm([textField("Name")]);
    const id = form.fields[0]?.id ?? "";
    for (let i = 0; i < 30; i += 1) {
      await submitAnswers(form, { [id]: `n${i}` });
    }
    const response = await api.get(`/api/forms/${form.id}/submissions/export.csv`, owner);
    expect(csvLines(response.text)).toHaveLength(1 + 30 + 1);
  });
});

describe("CSV export contract", () => {
  it("quotes a field with a semicolon and neutralizes a formula after leading spaces or a BOM", async () => {
    const form = await startForm([textField("Note")]);
    const id = form.fields[0]?.id ?? "";
    await submitAnswers(form, { [id]: "x;=1+1" });
    await submitAnswers(form, { [id]: "  =HYPERLINK(1)" });
    await submitAnswers(form, { [id]: "\uFEFF+1" });
    const response = await api.get(`/api/forms/${form.id}/submissions/export.csv`, owner);
    const cells = csvLines(response.text)
      .slice(1, 4)
      .map((line) => line.slice(line.indexOf(",") + 1));
    expect(cells).toEqual(["'\uFEFF+1", "'  =HYPERLINK(1)", '"x;=1+1"']);
  });

  it("keeps an older text answer in its own column after the field became a NUMBER", async () => {
    const form = await startForm([textField("Age")]);
    const id = form.fields[0]?.id ?? "";
    await submitAnswers(form, { [id]: "forty" });
    const retyped = await saveForm(api, owner, form, { fields: [{ id, type: "NUMBER", label: "Age", required: false }] });
    await submitAnswers(retyped, { [id]: 41 });

    const list = await api.get(listPath(form), owner);
    expect(list.body.columns).toEqual([
      { header: "Age", type: "NUMBER" },
      { header: "Age (2)", type: "SHORT_TEXT" },
    ]);
    expect((list.body.rows as { values: unknown[] }[]).map((row) => row.values)).toEqual([[41, null], [null, "forty"]]);

    const exported = await api.get(`/api/forms/${form.id}/submissions/export.csv`, owner);
    const lines = csvLines(exported.text);
    expect(lines[0]).toBe("Submitted at,Age,Age (2)");
    expect(lines[1]).toMatch(/Z,41,$/u);
    expect(lines[2]).toMatch(/Z,,forty$/u);
  });

  it("reads more than one database batch and keeps every row, newest first", async () => {
    const form = await startForm([textField("Name")]);
    const id = form.fields[0]?.id ?? "";
    await submitAnswers(form, { [id]: "seed" });
    await prisma.$executeRaw`
      INSERT INTO "Submission" ("id", "formId", "answers", "fieldsSnapshot", "submittedAt")
      SELECT gen_random_uuid(), s."formId", s."answers", s."fieldsSnapshot", s."submittedAt" + (g || ' seconds')::interval
      FROM "Submission" s, generate_series(1, 1100) AS g
      WHERE s."formId" = ${form.id}::uuid`;
    const response = await api.get(`/api/forms/${form.id}/submissions/export.csv`, owner);
    expect(response.status).toBe(200);
    const lines = csvLines(response.text);
    expect(lines).toHaveLength(1 + 1101 + 1);
    const times = lines.slice(1, 1102).map((line) => line.slice(0, 24));
    expect(times).toEqual([...times].sort().reverse());
    expect(new Set(times).size).toBe(1101);
  });
});

describe("CSV export size cap", () => {
  async function exportWith(limit: number | undefined, form: SavedForm): Promise<{ status: number; body: unknown; text: string }> {
    const capped = createApp(prisma, env, {
      dummyHash: "unused-dummy-hash",
      publicRateLimits: { getLimit: 100_000, postLimit: 100_000 },
      ...(limit === undefined ? {} : { exportLimitBytes: limit }),
    });
    const response = await apiClient(capped, env).get(`/api/forms/${form.id}/submissions/export.csv`, owner);
    return { status: response.status, body: response.body, text: response.text };
  }

  it("answers 413 EXPORT_TOO_LARGE with the error envelope and no file, and allows exactly the limit", async () => {
    const form = await startForm([textField("Name")]);
    const id = form.fields[0]?.id ?? "";
    for (let i = 0; i < 5; i += 1) {
      await submitAnswers(form, { [id]: `răspuns ${i} ✓` });
    }
    const whole = await exportWith(undefined, form);
    expect(whole.status).toBe(200);
    const size = Buffer.byteLength(whole.text, "utf8");

    const exact = await exportWith(size, form);
    expect(exact.status).toBe(200);
    expect(exact.text).toBe(whole.text);

    const over = await exportWith(size - 1, form);
    expect(over.status).toBe(413);
    expect(over.body).toEqual({
      error: { code: "EXPORT_TOO_LARGE", message: "This form has too many responses to export as one file." },
    });
    expect(over.text).not.toContain("Submitted at");
  });

  it("counts bytes, not characters", async () => {
    const form = await startForm([textField("Name")]);
    const id = form.fields[0]?.id ?? "";
    await submitAnswers(form, { [id]: "ééééééééé" });
    const whole = await exportWith(undefined, form);
    const bytes = Buffer.byteLength(whole.text, "utf8");
    expect(bytes).toBeGreaterThan(whole.text.length);
    expect((await exportWith(bytes - 1, form)).status).toBe(413);
  });

  it("still answers 404 first for another user's form, even over the limit", async () => {
    const form = await startForm([textField("Name")]);
    const capped = createApp(prisma, env, { dummyHash: "unused-dummy-hash", exportLimitBytes: 1 });
    const response = await apiClient(capped, env).get(`/api/forms/${form.id}/submissions/export.csv`, stranger);
    expect(response.status).toBe(404);
  });
});
