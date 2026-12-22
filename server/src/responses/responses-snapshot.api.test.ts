import type { Express } from "express";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { createApp } from "../app.js";
import { createPrismaClient } from "../db.js";
import { apiClient, createForm, createTestUser, saveForm, textField, type ApiClient, type SavedForm, type TestUser } from "../testing/api-harness.js";
import { readTestEnv } from "../testing/test-database.js";
import { createPrismaResponsesRepository } from "./responses.repository.js";

// A responses read must show one database snapshot: the current fields, the columns taken from
// old snapshots, the totals and the rows. This pins the rows query behind a gate, lets a form edit
// and a new submission commit meanwhile, and checks the read did not see them.

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const EMAIL_DOMAIN = "@responses-snapshot-test.example";

interface Gate {
  arrived: Promise<void>;
  release: () => void;
}

let gate: { markArrived: () => void; wait: Promise<void> } | null = null;

function hold(): Gate {
  let markArrived: () => void = () => undefined;
  let release: () => void = () => undefined;
  const arrived = new Promise<void>((resolve) => {
    markArrived = resolve;
  });
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  gate = { markArrived, wait };
  return { arrived, release };
}

// Rows are read with `submission.findMany`; the form, the aggregate and the columns are read before it.
const gated = prisma.$extends({
  query: {
    submission: {
      async findMany({ args, query }) {
        const active = gate;
        if (active !== null) {
          gate = null;
          active.markArrived();
          await active.wait;
        }
        return query(args);
      },
    },
  },
});

let app: Express;
let api: ApiClient;
let owner: TestUser;

beforeAll(async () => {
  await prisma.$connect();
  app = createApp(prisma, env, { dummyHash: "unused-dummy-hash", publicRateLimits: { getLimit: 100_000, postLimit: 100_000 } });
  api = apiClient(app, env);
});

afterEach(async () => {
  gate = null;
  await prisma.user.deleteMany({ where: { email: { endsWith: EMAIL_DOMAIN } } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function submit(form: SavedForm, fieldId: string, value: string): Promise<void> {
  const response = await api.post(`/api/public/forms/${form.slug}/submissions`).send({ answers: { [fieldId]: value } });
  expect(response.status).toBe(201);
}

describe("responses reads", () => {
  it("do not mix a form edit or a new submission that commits mid-read with what was read before", async () => {
    owner = await createTestUser(prisma, EMAIL_DOMAIN);
    const form = await saveForm(api, owner, await createForm(api, owner), { status: "PUBLISHED", fields: [textField("Name")] });
    const fieldId = form.fields[0]?.id ?? "";
    await submit(form, fieldId, "Ada");

    // The extended client only adds the gate; the repository uses it exactly like the plain one.
    const repository = createPrismaResponsesRepository(gated as unknown as PrismaClient);
    const held = hold();
    const read = repository.page(owner.id, form.id, 0, 10);
    // The overview has been read; the rows are about to be.
    await held.arrived;

    const renamed = await saveForm(api, owner, form, { fields: [textField("Full name", { id: fieldId })] });
    await submit(renamed, fieldId, "Bo");
    held.release();

    const snapshot = await read;
    expect(snapshot).not.toBeNull();
    expect(snapshot?.overview.total).toBe(1);
    expect(snapshot?.overview.currentFields.map((field) => field.label)).toEqual(["Name"]);
    expect(snapshot?.submissions.map((submission) => submission.answers[fieldId])).toEqual(["Ada"]);

    // The next read sees everything, under both labels.
    const later = await repository.page(owner.id, form.id, 0, 10);
    expect(later?.overview.total).toBe(2);
    expect(later?.submissions).toHaveLength(2);
    expect(later?.overview.snapshotColumns.map((column) => column.label)).toEqual(["Name", "Full name"]);
  });

  it("scopes the repository itself to the owner", async () => {
    owner = await createTestUser(prisma, EMAIL_DOMAIN);
    const stranger = await createTestUser(prisma, EMAIL_DOMAIN);
    const form = await saveForm(api, owner, await createForm(api, owner), { status: "PUBLISHED", fields: [textField("Name")] });
    const repository = createPrismaResponsesRepository(prisma);
    expect(await repository.page(stranger.id, form.id, 0, 10)).toBeNull();
    const consume = async ({ overview }: { overview: { slug: string } }): Promise<string> => overview.slug;
    expect(await repository.readForExport(stranger.id, form.id, consume)).toBeNull();
    expect(await repository.readForExport(owner.id, form.id, consume)).toBe(form.slug);
  });
});
