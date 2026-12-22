import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import type { PublicField, PublicForm, SubmissionTarget, SubmissionWrite } from "./types.js";

// Prisma access for the public routes. A form that is missing and a form that is not published
// are the same `not-found` value, so nothing here reveals which one it was.

export type PublishedFormResult<T> = { kind: "not-found" } | { kind: "found"; value: T };

export interface PublicFormsRepository {
  findPublished(slug: string): Promise<PublicForm | null>;
  /**
   * One transaction: `SELECT ... FROM "Form" JOIN "FormSlug" ... FOR SHARE OF f`, then re-check
   * `PUBLISHED`, then load the fields. The share lock blocks a concurrent `PUT` (which takes
   * `FOR UPDATE`) until this transaction ends, so the saved answers and snapshot come from the
   * definition the answers were validated against. `work` returns the write, or a result with none.
   */
  submit<T>(
    slug: string,
    work: (target: SubmissionTarget) => Promise<{ result: T; write: SubmissionWrite | null }>,
  ): Promise<PublishedFormResult<T>>;
}

function readOptions(value: Prisma.JsonValue): string[] | null {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : null;
}

function toPublicField(row: {
  id: string;
  type: PublicField["type"];
  label: string;
  placeholder: string | null;
  required: boolean;
  options: Prisma.JsonValue;
}): PublicField {
  return {
    id: row.id,
    type: row.type,
    label: row.label,
    placeholder: row.placeholder,
    required: row.required,
    options: readOptions(row.options),
  };
}

export function createPrismaPublicFormsRepository(prisma: PrismaClient): PublicFormsRepository {
  return {
    async findPublished(slug) {
      // Prisma reads the fields in a second query. One snapshot keeps them with the title and the
      // status they were published under: a concurrent PUT cannot slip an unpublished edit between the two.
      const row = await prisma.$transaction(
        (tx) =>
          tx.form.findFirst({
            where: { status: "PUBLISHED", formSlug: { slug } },
            select: { title: true, description: true, fields: { orderBy: { order: "asc" } } },
          }),
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
      if (row === null) {
        return null;
      }
      return { title: row.title, description: row.description, fields: row.fields.map(toPublicField) };
    },

    async submit(slug, work) {
      return prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string; status: string }[]>`
          SELECT f."id", f."status"::text AS "status"
          FROM "Form" f
          JOIN "FormSlug" s ON s."id" = f."formSlugId"
          WHERE s."slug" = ${slug}
          FOR SHARE OF f`;
        const row = locked[0];
        if (row === undefined || row.status !== "PUBLISHED") {
          return { kind: "not-found" } as const;
        }
        const form = await tx.form.findUniqueOrThrow({
          where: { id: row.id },
          select: { thankYouMessage: true, fields: { orderBy: { order: "asc" } } },
        });
        const target: SubmissionTarget = {
          formId: row.id,
          thankYouMessage: form.thankYouMessage,
          fields: form.fields.map(toPublicField),
        };
        const { result, write } = await work(target);
        if (write !== null) {
          await tx.submission.create({
            data: { formId: row.id, answers: write.answers, fieldsSnapshot: write.fieldsSnapshot },
          });
        }
        return { kind: "found", value: result } as const;
      });
    },
  };
}
