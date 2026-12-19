import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "./db.js";
import { readEnv } from "./env.js";

const env = readEnv({
  ...process.env,
  NODE_ENV: "test",
});
const prisma = createPrismaClient(env.DATABASE_URL);

function uniqueLabel(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

describe("FormSlug persistence", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects a duplicate FormSlug.slug", async () => {
    const slug = uniqueLabel("dup");
    await prisma.formSlug.create({
      data: { slug, reserved: false },
    });
    await expect(
      prisma.formSlug.create({
        data: { slug, reserved: false },
      }),
    ).rejects.toThrow();
  });

  it("requires Form.formSlugId and keeps FormSlug free of formId", async () => {
    const columns = await prisma.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'FormSlug'
    `;
    const names = columns.map((column) => column.column_name);
    expect(names).toEqual(expect.arrayContaining(["id", "slug", "reserved"]));
    expect(names).not.toContain("formId");

    const user = await prisma.user.create({
      data: {
        email: `${uniqueLabel("owner")}@example.test`,
        name: "Owner",
        passwordHash: "not-a-real-hash",
      },
    });

    await expect(
      prisma.$executeRaw`
        INSERT INTO "Form" ("id", "userId", "title", "status", "thankYouMessage", "createdAt", "updatedAt")
        VALUES (${randomUUID()}::uuid, ${user.id}::uuid, ${uniqueLabel("form")}, 'DRAFT', 'Thanks', NOW(), NOW())
      `,
    ).rejects.toThrow();
  });

  it("keeps FormSlug rows after Form delete and rejects FormSlug delete and truncate", async () => {
    const slug = uniqueLabel("keep");
    const formSlug = await prisma.formSlug.create({
      data: { slug, reserved: false },
    });
    const user = await prisma.user.create({
      data: {
        email: `${uniqueLabel("owner")}@example.test`,
        name: "Owner",
        passwordHash: "not-a-real-hash",
      },
    });
    const form = await prisma.form.create({
      data: {
        userId: user.id,
        formSlugId: formSlug.id,
        title: uniqueLabel("title"),
        status: "DRAFT",
        thankYouMessage: "Thanks",
      },
    });

    await prisma.form.delete({ where: { id: form.id } });

    const remaining = await prisma.formSlug.findUnique({ where: { id: formSlug.id } });
    expect(remaining?.slug).toBe(slug);

    await expect(prisma.formSlug.delete({ where: { id: formSlug.id } })).rejects.toThrow();
    await expect(prisma.$executeRaw`TRUNCATE TABLE "FormSlug"`).rejects.toThrow();
  });

  it("enforces the reserved-slug CHECK", async () => {
    await expect(
      prisma.formSlug.create({
        data: { slug: "product-feedback-survey", reserved: false },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.formSlug.create({
        data: { slug: uniqueLabel("other"), reserved: true },
      }),
    ).rejects.toThrow();
  });

  it("rejects slug or reserved mutation and allows a same-value upsert", async () => {
    const slug = uniqueLabel("immutable");
    const formSlug = await prisma.formSlug.create({
      data: { slug, reserved: false },
    });

    await expect(
      prisma.formSlug.update({
        where: { id: formSlug.id },
        data: { slug: uniqueLabel("changed") },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.formSlug.update({
        where: { id: formSlug.id },
        data: { reserved: true },
      }),
    ).rejects.toThrow();

    const upserted = await prisma.formSlug.upsert({
      where: { slug },
      create: { slug, reserved: false },
      update: { slug, reserved: false },
    });
    expect(upserted.id).toBe(formSlug.id);
  });

  it("has FormSlug reject triggers and the reserved-slug CHECK after migration", async () => {
    const constraints = await prisma.$queryRaw<Array<{ conname: string }>>`
      SELECT conname
      FROM pg_constraint
      WHERE conname = 'FormSlug_reserved_matches_canonical_slugs'
    `;
    expect(constraints).toHaveLength(1);

    const triggers = await prisma.$queryRaw<Array<{ tgname: string }>>`
      SELECT tgname
      FROM pg_trigger
      WHERE tgname IN ('form_slug_immutable', 'form_slug_no_delete', 'form_slug_no_truncate')
    `;
    expect(triggers.map((trigger) => trigger.tgname).sort()).toEqual([
      "form_slug_immutable",
      "form_slug_no_delete",
      "form_slug_no_truncate",
    ]);
  });
});
