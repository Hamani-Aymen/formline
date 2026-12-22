import type { PrismaClient } from "../../generated/prisma/client.js";
import { parseAnswers, parseSnapshot } from "../field-snapshot.js";
import { FIELD_TYPES, type FieldType } from "../field-types.js";
import type { CurrentField, SnapshotColumn, StoredSubmission } from "./columns.js";

// Prisma access for responses. Every method takes the owner's `userId`; a missing form and
// another user's form both return `null`.

export interface ResponsesOverview {
  slug: string;
  currentFields: CurrentField[];
  /** `(fieldId, label)` pairs from every stored submission, ordered by first appearance. */
  snapshotColumns: SnapshotColumn[];
  total: number;
  lastSubmittedAt: Date | null;
}

export interface ResponsesRepository {
  overview(userId: string, formId: string): Promise<ResponsesOverview | null>;
  /** Newest first by `submittedAt`, then `id`. */
  page(formId: string, skip: number, take: number): Promise<StoredSubmission[]>;
  all(formId: string): Promise<StoredSubmission[]>;
}

interface SnapshotColumnRow {
  fieldId: string;
  label: string;
  type: string;
}

function isFieldType(value: string): value is FieldType {
  return FIELD_TYPES.some((type) => type === value);
}

const EXPORT_BATCH = 500;

export function createPrismaResponsesRepository(prisma: PrismaClient): ResponsesRepository {
  function toStored(row: { id: string; submittedAt: Date; answers: unknown; fieldsSnapshot: unknown }): StoredSubmission {
    return {
      id: row.id,
      submittedAt: row.submittedAt,
      answers: parseAnswers(row.answers),
      snapshot: parseSnapshot(row.fieldsSnapshot),
    };
  }

  return {
    async overview(userId, formId) {
      const form = await prisma.form.findFirst({
        where: { id: formId, userId },
        select: {
          formSlug: { select: { slug: true } },
          fields: { orderBy: { order: "asc" }, select: { id: true, type: true, label: true } },
        },
      });
      if (form === null) {
        return null;
      }
      const [aggregate, pairs] = await Promise.all([
        prisma.submission.aggregate({ where: { formId }, _count: { _all: true }, _max: { submittedAt: true } }),
        // The first appearance of each (fieldId, label): earliest submission, then snapshot position.
        prisma.$queryRaw<SnapshotColumnRow[]>`
          SELECT "fieldId", "label", "type" FROM (
            SELECT DISTINCT ON (e.elem->>'id', e.elem->>'label')
              e.elem->>'id' AS "fieldId",
              e.elem->>'label' AS "label",
              e.elem->>'type' AS "type",
              s."submittedAt" AS "at",
              s."id" AS "submissionId",
              e.pos AS "pos"
            FROM "Submission" s
            CROSS JOIN LATERAL jsonb_array_elements(s."fieldsSnapshot") WITH ORDINALITY AS e(elem, pos)
            WHERE s."formId" = ${formId}::uuid
              AND jsonb_typeof(s."fieldsSnapshot") = 'array'
              AND jsonb_typeof(e.elem) = 'object'
              AND e.elem->>'type' <> 'HEADING'
              AND e.elem->>'id' IS NOT NULL
              AND e.elem->>'label' IS NOT NULL
            ORDER BY e.elem->>'id', e.elem->>'label', s."submittedAt" ASC, s."id" ASC, e.pos ASC
          ) first_seen
          ORDER BY "at" ASC, "submissionId" ASC, "pos" ASC`,
      ]);
      const snapshotColumns = pairs.flatMap((pair) =>
        isFieldType(pair.type) ? [{ fieldId: pair.fieldId, label: pair.label, type: pair.type }] : [],
      );
      return {
        slug: form.formSlug.slug,
        currentFields: form.fields,
        snapshotColumns,
        total: aggregate._count._all,
        lastSubmittedAt: aggregate._max.submittedAt,
      };
    },

    async page(formId, skip, take) {
      const rows = await prisma.submission.findMany({
        where: { formId },
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
        skip,
        take,
      });
      return rows.map(toStored);
    },

    async all(formId) {
      const stored: StoredSubmission[] = [];
      let cursor: { id: string } | undefined;
      for (;;) {
        const rows = await prisma.submission.findMany({
          where: { formId },
          orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
          take: EXPORT_BATCH,
          ...(cursor === undefined ? {} : { cursor, skip: 1 }),
        });
        stored.push(...rows.map(toStored));
        const last = rows.at(-1);
        if (last === undefined || rows.length < EXPORT_BATCH) {
          return stored;
        }
        cursor = { id: last.id };
      }
    },
  };
}
