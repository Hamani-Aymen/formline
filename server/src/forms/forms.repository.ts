import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { isUniqueViolationOn } from "../db-errors.js";
import type { FieldInput, FieldRecord, FormRecord, FormReplacement, FormSummary, NewFormSpec } from "./types.js";

// Prisma access for forms. Every method takes the owner's `userId`: there is no unscoped lookup,
// and a missing form and another user's form produce the same `not-found` value.

export type CreateOutcome = { kind: "created"; form: FormRecord } | { kind: "slug-taken" };
export type DuplicateOutcome = CreateOutcome | { kind: "not-found" };
export type OwnedFormResult<T> = { kind: "not-found" } | { kind: "found"; value: T };

/** A form row the caller owns, locked `FOR UPDATE` for the rest of the transaction. */
export interface LockedForm {
  readonly isCanonical: boolean;
  /** Read after the lock was taken, in the same transaction. */
  readonly current: FormRecord;
  /** Writes the form and its full ordered field list; returns what was stored. */
  replace(next: FormReplacement): Promise<FormRecord>;
  /** Deletes the form (fields and submissions cascade). The `FormSlug` row stays. */
  remove(): Promise<void>;
}

export interface FormsRepository {
  list(userId: string): Promise<FormSummary[]>;
  find(userId: string, id: string): Promise<FormRecord | null>;
  /** One atomic write of `FormSlug` then `Form`. A taken slug rolls everything back. */
  create(userId: string, slug: string, spec: NewFormSpec): Promise<CreateOutcome>;
  /** Copies an owned form as a DRAFT while holding `FOR SHARE` on the source row. */
  duplicate(userId: string, sourceId: string, slug: string, title: string): Promise<DuplicateOutcome>;
  /**
   * Ownership and the row lock in one statement: `WHERE id = $1 AND "userId" = $2 FOR UPDATE`.
   * No row means `not-found` for a missing form and for another user's form alike, and a
   * non-owner never waits behind another user's lock. `work` runs inside the transaction.
   */
  withOwnedForm<T>(userId: string, id: string, work: (form: LockedForm) => Promise<T>): Promise<OwnedFormResult<T>>;
}

const SLUG_CONSTRAINT = "FormSlug_slug_key";

const FORM_SELECT = {
  id: true,
  title: true,
  description: true,
  status: true,
  thankYouMessage: true,
  createdAt: true,
  updatedAt: true,
  formSlug: { select: { slug: true, reserved: true } },
  fields: { orderBy: { order: "asc" as const } },
} satisfies Prisma.FormSelect;

type FormRow = Prisma.FormGetPayload<{ select: typeof FORM_SELECT }>;
type Tx = Prisma.TransactionClient;

function readOptions(value: Prisma.JsonValue): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return value.filter((item): item is string => typeof item === "string");
}

function toFieldRecord(row: FormRow["fields"][number]): FieldRecord {
  return {
    id: row.id,
    type: row.type,
    label: row.label,
    placeholder: row.placeholder,
    required: row.required,
    options: readOptions(row.options),
    order: row.order,
  };
}

function toFormRecord(row: FormRow): FormRecord {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    thankYouMessage: row.thankYouMessage,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    slug: row.formSlug.slug,
    isCanonical: row.formSlug.reserved,
    fields: row.fields.map(toFieldRecord),
  };
}

/** A field without options is SQL NULL, not JSON null (docs/ai/M1-module-2-plan.md). */
function optionsData(options: string[] | null): string[] | typeof Prisma.DbNull {
  return options === null ? Prisma.DbNull : options;
}

function fieldData(field: FieldInput, order: number) {
  return {
    type: field.type,
    label: field.label,
    placeholder: field.placeholder,
    required: field.required,
    options: optionsData(field.options),
    order,
  };
}

async function readForm(tx: Tx, id: string): Promise<FormRecord> {
  const row = await tx.form.findUniqueOrThrow({ where: { id }, select: FORM_SELECT });
  return toFormRecord(row);
}

async function replaceForm(tx: Tx, formId: string, next: FormReplacement): Promise<FormRecord> {
  await tx.form.update({
    where: { id: formId },
    data: {
      title: next.title,
      description: next.description,
      thankYouMessage: next.thankYouMessage,
      status: next.status,
      updatedAt: next.updatedAt,
    },
  });

  const keptIds = next.fields.flatMap((field) => (field.id === undefined ? [] : [field.id]));
  await tx.formField.deleteMany({ where: { formId, id: { notIn: keptIds } } });

  for (const [order, field] of next.fields.entries()) {
    if (field.id === undefined) {
      await tx.formField.create({ data: { formId, ...fieldData(field, order) } });
      continue;
    }
    // Written by id and form: a count other than 1 means a row moved under the lock, which cannot happen.
    const result = await tx.formField.updateMany({ where: { id: field.id, formId }, data: fieldData(field, order) });
    if (result.count !== 1) {
      throw new Error("form field changed under the form lock");
    }
  }
  return readForm(tx, formId);
}

export function createPrismaFormsRepository(prisma: PrismaClient): FormsRepository {
  /**
   * A taken slug is a unique violation on `FormSlug_slug_key` and nothing else, confirmed by a
   * lookup that the slug exists now (plan section 3). Any other error is not a slug collision.
   */
  async function isTakenSlug(err: unknown, slug: string): Promise<boolean> {
    if (!isUniqueViolationOn(err, SLUG_CONSTRAINT)) {
      return false;
    }
    const existing = await prisma.formSlug.findUnique({ where: { slug }, select: { id: true } });
    return existing !== null;
  }

  return {
    async list(userId) {
      const rows = await prisma.form.findMany({
        where: { userId },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          title: true,
          description: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          formSlug: { select: { slug: true, reserved: true } },
          _count: { select: { submissions: true } },
        },
      });
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        status: row.status,
        slug: row.formSlug.slug,
        isCanonical: row.formSlug.reserved,
        responseCount: row._count.submissions,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }));
    },

    async find(userId, id) {
      const row = await prisma.form.findFirst({ where: { id, userId }, select: FORM_SELECT });
      return row === null ? null : toFormRecord(row);
    },

    async create(userId, slug, spec) {
      try {
        const row = await prisma.form.create({
          data: {
            user: { connect: { id: userId } },
            title: spec.title,
            status: "DRAFT",
            thankYouMessage: spec.thankYouMessage,
            formSlug: { create: { slug, reserved: false } },
          },
          select: FORM_SELECT,
        });
        return { kind: "created", form: toFormRecord(row) };
      } catch (err) {
        if (await isTakenSlug(err, slug)) {
          return { kind: "slug-taken" };
        }
        throw err;
      }
    },

    async duplicate(userId, sourceId, slug, title) {
      try {
        return await prisma.$transaction(async (tx): Promise<DuplicateOutcome> => {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "Form" WHERE "id" = ${sourceId}::uuid AND "userId" = ${userId}::uuid FOR SHARE`;
          if (locked.length === 0) {
            return { kind: "not-found" };
          }
          const source = await readForm(tx, sourceId);
          const row = await tx.form.create({
            data: {
              user: { connect: { id: userId } },
              title,
              description: source.description,
              thankYouMessage: source.thankYouMessage,
              status: "DRAFT",
              formSlug: { create: { slug, reserved: false } },
              fields: {
                create: source.fields.map((field, order) => ({
                  type: field.type,
                  label: field.label,
                  placeholder: field.placeholder,
                  required: field.required,
                  options: optionsData(field.options),
                  order,
                })),
              },
            },
            select: FORM_SELECT,
          });
          return { kind: "created", form: toFormRecord(row) };
        });
      } catch (err) {
        if (await isTakenSlug(err, slug)) {
          return { kind: "slug-taken" };
        }
        throw err;
      }
    },

    async withOwnedForm(userId, id, work) {
      return prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "Form" WHERE "id" = ${id}::uuid AND "userId" = ${userId}::uuid FOR UPDATE`;
        if (locked.length === 0) {
          return { kind: "not-found" } as const;
        }
        const current = await readForm(tx, id);
        const form: LockedForm = {
          isCanonical: current.isCanonical,
          current,
          replace: (next) => replaceForm(tx, id, next),
          remove: async () => {
            await tx.form.delete({ where: { id } });
          },
        };
        return { kind: "found", value: await work(form) } as const;
      });
    },
  };
}
