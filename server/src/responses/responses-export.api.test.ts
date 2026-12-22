import type { Express } from "express";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { createApp } from "../app.js";
import { createPrismaClient } from "../db.js";
import { apiClient, createForm, createTestUser, saveForm, textField, type ApiClient, type SavedForm, type TestUser } from "../testing/api-harness.js";
import { readTestEnv } from "../testing/test-database.js";
import { createPrismaResponsesRepository, type ExportBatching } from "./responses.repository.js";
import { createResponsesService } from "./responses.service.js";

// The export reads in batches bounded by stored bytes, from one database snapshot, and stops
// reading as soon as the output cap is reached.

const env = readTestEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const EMAIL_DOMAIN = "@responses-export-test.example";

let findManyCalls = 0;
const counted = prisma.$extends({
  query: {
    submission: {
      async findMany({ args, query }) {
        findManyCalls += 1;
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
  findManyCalls = 0;
  await prisma.user.deleteMany({ where: { email: { endsWith: EMAIL_DOMAIN } } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

function repositoryWith(batching: ExportBatching) {
  return createPrismaResponsesRepository(counted as unknown as PrismaClient, batching);
}

async function publishedForm(): Promise<{ form: SavedForm; fieldId: string }> {
  owner = await createTestUser(prisma, EMAIL_DOMAIN);
  const form = await saveForm(api, owner, await createForm(api, owner), { status: "PUBLISHED", fields: [textField("Name")] });
  return { form, fieldId: form.fields[0]?.id ?? "" };
}

async function submit(form: SavedForm, fieldId: string, value: string): Promise<void> {
  const response = await api.post(`/api/public/forms/${form.slug}/submissions`).send({ answers: { [fieldId]: value } });
  expect(response.status).toBe(201);
}

/** One submission per second after the first, with an answer of `size` characters. */
async function addBigRows(form: SavedForm, fieldId: string, count: number, size: number): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO "Submission" ("id", "formId", "answers", "fieldsSnapshot", "submittedAt")
    SELECT gen_random_uuid(), s."formId", jsonb_build_object(${fieldId}::text, repeat('x', ${size}::int)), s."fieldsSnapshot",
           s."submittedAt" + (g || ' seconds')::interval
    FROM "Submission" s, generate_series(1, ${count}::int) AS g
    WHERE s."formId" = ${form.id}::uuid`;
}

async function batchSizes(batching: ExportBatching, formId: string): Promise<number[]> {
  const sizes: number[] = [];
  await repositoryWith(batching).readForExport(owner.id, formId, async ({ batches }) => {
    for await (const batch of batches) {
      sizes.push(batch.length);
    }
  });
  return sizes;
}

describe("export batches", () => {
  it("are bounded by stored bytes, not only by row count", async () => {
    const { form, fieldId } = await publishedForm();
    await submit(form, fieldId, "seed");
    await addBigRows(form, fieldId, 6, 300_000);
    await prisma.submission.deleteMany({ where: { formId: form.id, answers: { path: [fieldId], equals: "seed" } } });

    // About 300 KB per row: a 700 KB budget fits two rows, never three.
    expect(await batchSizes({ maxRows: 500, byteBudget: 700_000 }, form.id)).toEqual([2, 2, 2]);
    // A row larger than the budget still goes out, alone.
    expect(await batchSizes({ maxRows: 500, byteBudget: 100_000 }, form.id)).toEqual([1, 1, 1, 1, 1, 1]);
    // The row cap still applies when the rows are small.
    expect(await batchSizes({ maxRows: 4, byteBudget: 100_000_000 }, form.id)).toEqual([4, 2]);
  });

  it("keep newest-first order and every row across batches and size pages", async () => {
    const { form, fieldId } = await publishedForm();
    for (let i = 0; i < 7; i += 1) {
      await submit(form, fieldId, `row ${i}`);
    }
    const seen: string[] = [];
    await repositoryWith({ maxRows: 3, byteBudget: 10_000_000 }).readForExport(owner.id, form.id, async ({ batches }) => {
      for await (const batch of batches) {
        seen.push(...batch.map((submission) => String(submission.answers[fieldId])));
      }
    });
    expect(seen).toEqual(["row 6", "row 5", "row 4", "row 3", "row 2", "row 1", "row 0"]);
  });

  it("stop further database reads as soon as the output cap is reached", async () => {
    const { form, fieldId } = await publishedForm();
    for (let i = 0; i < 10; i += 1) {
      await submit(form, fieldId, `row ${i}`);
    }
    const batching: ExportBatching = { maxRows: 2, byteBudget: 10_000_000 };
    const whole = await createResponsesService(repositoryWith(batching)).exportCsv(owner.id, form.id);
    if (whole.kind !== "found") {
      throw new Error("the full export should fit");
    }
    expect(findManyCalls).toBe(5);

    // The cap fits the header and three rows. The fourth row is the second one of the second batch.
    const fits = whole.chunks.slice(0, 4).reduce((sum, chunk) => sum + chunk.length, 0);
    findManyCalls = 0;
    const refused = await createResponsesService(repositoryWith(batching), { exportLimitBytes: fits }).exportCsv(owner.id, form.id);
    expect(refused).toEqual({ kind: "too-large" });
    expect(findManyCalls).toBe(2);
  });

  it("show one database snapshot even when the form and its responses change between batches", async () => {
    const { form, fieldId } = await publishedForm();
    for (let i = 0; i < 5; i += 1) {
      await submit(form, fieldId, `before ${i}`);
    }
    const repository = repositoryWith({ maxRows: 2, byteBudget: 10_000_000 });
    const seen: string[] = [];
    let total = -1;
    let labels: string[] = [];

    await repository.readForExport(owner.id, form.id, async ({ overview, batches }) => {
      total = overview.total;
      labels = overview.currentFields.map((field) => field.label);
      let first = true;
      for await (const batch of batches) {
        seen.push(...batch.map((submission) => String(submission.answers[fieldId])));
        if (first) {
          first = false;
          // Between batch one and batch two, all committed: rename the field, add a newer response, and add an
          // OLDER one. Only the older one lies in the part still to be read, so only it can show a non-snapshot read.
          const renamed = await saveForm(api, owner, form, { fields: [textField("Full name", { id: fieldId })] });
          await submit(renamed, fieldId, "after");
          await prisma.$executeRaw`
            INSERT INTO "Submission" ("id", "formId", "answers", "fieldsSnapshot", "submittedAt")
            SELECT gen_random_uuid(), s."formId", jsonb_build_object(${fieldId}::text, 'older'::text), s."fieldsSnapshot", s."submittedAt" - interval '1 day'
            FROM "Submission" s WHERE s."formId" = ${form.id}::uuid ORDER BY s."submittedAt" ASC LIMIT 1`;
        }
      }
    });

    expect(total).toBe(5);
    expect(labels).toEqual(["Name"]);
    expect(seen).toEqual(["before 4", "before 3", "before 2", "before 1", "before 0"]);

    // The next export sees the change.
    const later = await repository.readForExport(owner.id, form.id, async ({ overview }) => overview.total);
    expect(later).toBe(7);
  });
});
