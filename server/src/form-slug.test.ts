import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { requireTestDatabaseUrl } from "./testing/test-database.js";

const { Client, DatabaseError } = pg;

// PostgreSQL pg_trigger.tgtype bits.
const TRIGGER_ROW = 1;
const TRIGGER_BEFORE = 2;
const TRIGGER_DELETE = 8;
const TRIGGER_UPDATE = 16;
const TRIGGER_TRUNCATE = 32;

const CANONICAL_SLUGS = ["product-feedback-survey", "beta-waitlist"] as const;
const REJECT_REMOVAL = "FormSlug rows cannot be deleted or truncated";
const REJECT_MUTATION = "FormSlug slug and reserved are immutable";

const client = new Client({ connectionString: requireTestDatabaseUrl() });

// Users created by a test are deleted afterwards (cascade removes their forms).
// FormSlug rows are never deleted: the database forbids it.
const createdUserIds: string[] = [];

function uniqueLabel(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

async function failure(statement: Promise<unknown>): Promise<InstanceType<typeof DatabaseError>> {
  try {
    await statement;
  } catch (error) {
    if (error instanceof DatabaseError) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected the statement to fail, but it succeeded");
}

async function insertSlug(slug: string, reserved = false): Promise<string> {
  const id = randomUUID();
  await client.query(`INSERT INTO "FormSlug" ("id", "slug", "reserved") VALUES ($1, $2, $3)`, [id, slug, reserved]);
  return id;
}

async function insertUser(): Promise<string> {
  const id = randomUUID();
  await client.query(`INSERT INTO "User" ("id", "email", "name", "passwordHash") VALUES ($1, $2, 'Owner', 'not-a-hash')`, [
    id,
    `${uniqueLabel("owner")}@example.test`,
  ]);
  createdUserIds.push(id);
  return id;
}

async function insertForm(userId: string, formSlugId: string): Promise<string> {
  const id = randomUUID();
  await client.query(
    `INSERT INTO "Form" ("id", "userId", "formSlugId", "title", "status", "thankYouMessage", "updatedAt")
     VALUES ($1, $2, $3, $4, 'DRAFT', 'Thanks', NOW())`,
    [id, userId, formSlugId, uniqueLabel("title")],
  );
  return id;
}

async function count(table: "FormSlug" | "Form", id: string): Promise<number> {
  const result = await client.query<{ n: string }>(`SELECT count(*) AS n FROM "${table}" WHERE "id" = $1`, [id]);
  return Number(result.rows[0]?.n);
}

describe("FormSlug and Form persistence (test database)", () => {
  beforeAll(async () => {
    await client.connect();
  });

  afterEach(async () => {
    if (createdUserIds.length > 0) {
      await client.query(`DELETE FROM "User" WHERE "id" = ANY($1::uuid[])`, [createdUserIds.splice(0)]);
    }
  });

  afterAll(async () => {
    await client.end();
  });

  describe("slug namespace", () => {
    it("rejects a duplicate FormSlug.slug with a unique violation", async () => {
      const slug = uniqueLabel("dup");
      await insertSlug(slug);
      const error = await failure(insertSlug(slug));
      expect(error.code).toBe("23505");
      expect(error.constraint).toBe("FormSlug_slug_key");
    });
  });

  describe("reserved-slug CHECK", () => {
    it("accepts each canonical slug with reserved = true", async () => {
      for (const slug of CANONICAL_SLUGS) {
        await client.query(`INSERT INTO "FormSlug" ("id", "slug", "reserved") VALUES ($1, $2, true) ON CONFLICT ("slug") DO NOTHING`, [
          randomUUID(),
          slug,
        ]);
        const result = await client.query<{ reserved: boolean }>(`SELECT "reserved" FROM "FormSlug" WHERE "slug" = $1`, [slug]);
        expect(result.rows).toEqual([{ reserved: true }]);
      }
    });

    it("rejects a canonical slug with reserved = false", async () => {
      for (const slug of CANONICAL_SLUGS) {
        const error = await failure(insertSlug(slug, false));
        expect(error.code).toBe("23514");
        expect(error.constraint).toBe("FormSlug_reserved_matches_canonical_slugs");
      }
    });

    it("rejects any other slug with reserved = true", async () => {
      const error = await failure(insertSlug(uniqueLabel("other"), true));
      expect(error.code).toBe("23514");
      expect(error.constraint).toBe("FormSlug_reserved_matches_canonical_slugs");
    });
  });

  describe("Form to FormSlug link", () => {
    it("has no formId column on FormSlug", async () => {
      const result = await client.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'FormSlug'`,
      );
      const names = result.rows.map((row) => row.column_name).sort();
      expect(names).toEqual(["id", "reserved", "slug"]);
    });

    it("rejects a Form without formSlugId (not-null violation)", async () => {
      const userId = await insertUser();
      const error = await failure(
        client.query(
          `INSERT INTO "Form" ("id", "userId", "title", "status", "thankYouMessage", "updatedAt")
           VALUES ($1, $2, $3, 'DRAFT', 'Thanks', NOW())`,
          [randomUUID(), userId, uniqueLabel("title")],
        ),
      );
      expect(error.code).toBe("23502");
      expect(error.column).toBe("formSlugId");
    });

    it("rejects a Form that points at a nonexistent FormSlug (foreign key violation)", async () => {
      const userId = await insertUser();
      const error = await failure(insertForm(userId, randomUUID()));
      expect(error.code).toBe("23503");
      expect(error.constraint).toBe("Form_formSlugId_fkey");
    });

    it("rejects two Forms that reference the same FormSlug (unique violation)", async () => {
      const userId = await insertUser();
      const slugId = await insertSlug(uniqueLabel("shared"));
      await insertForm(userId, slugId);
      const error = await failure(insertForm(userId, slugId));
      expect(error.code).toBe("23505");
      expect(error.constraint).toBe("Form_formSlugId_key");
    });
  });

  describe("FormSlug is never deleted", () => {
    it("keeps the FormSlug row after its Form is deleted", async () => {
      const userId = await insertUser();
      const slugId = await insertSlug(uniqueLabel("keep"));
      const formId = await insertForm(userId, slugId);

      await client.query(`DELETE FROM "Form" WHERE "id" = $1`, [formId]);

      expect(await count("Form", formId)).toBe(0);
      expect(await count("FormSlug", slugId)).toBe(1);
    });

    it("keeps the FormSlug row after its owner User is deleted (cascade removes the Form only)", async () => {
      const userId = await insertUser();
      const slugId = await insertSlug(uniqueLabel("cascade"));
      const formId = await insertForm(userId, slugId);

      await client.query(`DELETE FROM "User" WHERE "id" = $1`, [userId]);

      expect(await count("Form", formId)).toBe(0);
      expect(await count("FormSlug", slugId)).toBe(1);
    });

    it("rejects deleting an unlinked FormSlug through the delete trigger", async () => {
      const slugId = await insertSlug(uniqueLabel("unlinked"));
      const error = await failure(client.query(`DELETE FROM "FormSlug" WHERE "id" = $1`, [slugId]));
      expect(error.code).toBe("P0001");
      expect(error.message).toBe(REJECT_REMOVAL);
      expect(await count("FormSlug", slugId)).toBe(1);
    });

    it("rejects deleting a referenced FormSlug through the delete trigger", async () => {
      const userId = await insertUser();
      const slugId = await insertSlug(uniqueLabel("referenced"));
      await insertForm(userId, slugId);
      const error = await failure(client.query(`DELETE FROM "FormSlug" WHERE "id" = $1`, [slugId]));
      expect(error.code).toBe("P0001");
      expect(error.message).toBe(REJECT_REMOVAL);
    });
  });

  describe("FormSlug immutability", () => {
    it("rejects changing slug through the update trigger", async () => {
      const slugId = await insertSlug(uniqueLabel("immutable"));
      const error = await failure(
        client.query(`UPDATE "FormSlug" SET "slug" = $2 WHERE "id" = $1`, [slugId, uniqueLabel("changed")]),
      );
      expect(error.code).toBe("P0001");
      expect(error.message).toBe(REJECT_MUTATION);
    });

    it("rejects changing reserved through the update trigger, not the CHECK", async () => {
      const slugId = await insertSlug(uniqueLabel("immutable"));
      const error = await failure(client.query(`UPDATE "FormSlug" SET "reserved" = true WHERE "id" = $1`, [slugId]));
      expect(error.code).toBe("P0001");
      expect(error.message).toBe(REJECT_MUTATION);
    });

    it("allows an update that writes the same slug and reserved", async () => {
      const slug = uniqueLabel("same");
      const slugId = await insertSlug(slug);
      await client.query(`UPDATE "FormSlug" SET "slug" = $2, "reserved" = false WHERE "id" = $1`, [slugId, slug]);
      const upsert = await client.query<{ id: string }>(
        `INSERT INTO "FormSlug" ("id", "slug", "reserved") VALUES ($1, $2, false)
         ON CONFLICT ("slug") DO UPDATE SET "slug" = EXCLUDED."slug", "reserved" = EXCLUDED."reserved"
         RETURNING "id"`,
        [randomUUID(), slug],
      );
      expect(upsert.rows[0]?.id).toBe(slugId);
    });
  });

  describe("applied database objects (pg_catalog)", () => {
    it("has exactly the three enabled FormSlug triggers on public.FormSlug with the right timing and event", async () => {
      const result = await client.query<{
        tgname: string;
        tgtype: number;
        tgenabled: string;
        proname: string;
        definition: string;
      }>(
        `SELECT t.tgname, t.tgtype, t.tgenabled, p.proname, pg_get_functiondef(p.oid) AS definition
           FROM pg_trigger t
           JOIN pg_class c ON c.oid = t.tgrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_proc p ON p.oid = t.tgfoid
          WHERE n.nspname = 'public' AND c.relname = 'FormSlug' AND NOT t.tgisinternal
          ORDER BY t.tgname`,
      );

      expect(result.rows.map((row) => row.tgname)).toEqual([
        "form_slug_immutable",
        "form_slug_no_delete",
        "form_slug_no_truncate",
      ]);

      const byName = new Map(result.rows.map((row) => [row.tgname, row]));
      const immutable = byName.get("form_slug_immutable");
      const noDelete = byName.get("form_slug_no_delete");
      const noTruncate = byName.get("form_slug_no_truncate");

      // Row-level BEFORE UPDATE.
      expect(immutable?.tgtype).toBe(TRIGGER_ROW | TRIGGER_BEFORE | TRIGGER_UPDATE);
      // Row-level BEFORE DELETE.
      expect(noDelete?.tgtype).toBe(TRIGGER_ROW | TRIGGER_BEFORE | TRIGGER_DELETE);
      // Statement-level BEFORE TRUNCATE (no ROW bit).
      expect(noTruncate?.tgtype).toBe(TRIGGER_BEFORE | TRIGGER_TRUNCATE);

      for (const trigger of result.rows) {
        // 'O' = enabled in origin and local session replication roles.
        expect(trigger.tgenabled, trigger.tgname).toBe("O");
      }

      expect(immutable?.proname).toBe("formline_forbid_form_slug_mutation");
      expect(immutable?.definition).toContain(REJECT_MUTATION);
      expect(noDelete?.proname).toBe("formline_forbid_form_slug_removal");
      expect(noTruncate?.proname).toBe("formline_forbid_form_slug_removal");
      expect(noDelete?.definition).toContain(REJECT_REMOVAL);
      expect(noDelete?.definition).toContain("RAISE EXCEPTION");
    });

    it("has a validated reserved-slug CHECK on public.FormSlug", async () => {
      const result = await client.query<{ contype: string; convalidated: boolean; definition: string }>(
        `SELECT con.contype, con.convalidated, pg_get_constraintdef(con.oid) AS definition
           FROM pg_constraint con
           JOIN pg_class c ON c.oid = con.conrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'FormSlug'
            AND con.conname = 'FormSlug_reserved_matches_canonical_slugs'`,
      );
      expect(result.rows).toHaveLength(1);
      const row = result.rows[0];
      expect(row?.contype).toBe("c");
      expect(row?.convalidated).toBe(true);
      for (const slug of CANONICAL_SLUGS) {
        expect(row?.definition).toContain(slug);
      }
    });

    it("restricts deleting a referenced FormSlug at the foreign key", async () => {
      const result = await client.query<{ contype: string; confdeltype: string; convalidated: boolean }>(
        `SELECT con.contype, con.confdeltype, con.convalidated
           FROM pg_constraint con
           JOIN pg_class c ON c.oid = con.conrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'Form' AND con.conname = 'Form_formSlugId_fkey'`,
      );
      expect(result.rows).toEqual([{ contype: "f", confdeltype: "r", convalidated: true }]);
    });
  });
});
