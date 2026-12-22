import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { parseAnswers, parseSnapshot } from "../field-snapshot.js";
import { FIELD_TYPES, type FieldType } from "../field-types.js";
import type { CurrentField, SnapshotColumn, StoredSubmission } from "./columns.js";

// Prisma access for responses. Every method takes the owner's `userId` and scopes its first read
// by it; a missing form and another user's form both return `null`. Each method reads the form,
// the columns, the totals and the rows inside one REPEATABLE READ transaction, so a form edit or a
// new submission that commits meanwhile cannot make the columns disagree with the rows.

export interface ResponsesOverview {
  slug: string;
  currentFields: CurrentField[];
  /** `(fieldId, label, type)` triples from every stored submission, ordered by first appearance. */
  snapshotColumns: SnapshotColumn[];
  total: number;
  lastSubmittedAt: Date | null;
}

/** What one read saw: all of it from the same database snapshot. */
export interface ResponsesSnapshot {
  overview: ResponsesOverview;
  submissions: StoredSubmission[];
}

/** What an export reads: the overview, then the submissions in bounded batches. */
export interface ExportRead {
  overview: ResponsesOverview;
  /** At most `EXPORT_BATCH` submissions per batch, newest first by `submittedAt`, then `id`. Stopping early stops the reads. */
  batches: AsyncGenerator<StoredSubmission[], void>;
}

export interface ResponsesRepository {
  /** One page, newest first by `submittedAt`, then `id`. */
  page(userId: string, formId: string, skip: number, take: number): Promise<ResponsesSnapshot | null>;
  /**
   * Runs `consume` against one database snapshot of the form: the overview and every batch come
   * from the same REPEATABLE READ transaction, which stays open until `consume` settles. `null`
   * when the form is missing or is not the owner's.
   */
  readForExport<T>(userId: string, formId: string, consume: (read: ExportRead) => Promise<T>): Promise<T | null>;
}

interface SnapshotColumnRow {
  fieldId: string;
  label: string;
  type: string;
}

function isFieldType(value: string): value is FieldType {
  return FIELD_TYPES.some((type) => type === value);
}

export const EXPORT_BATCH = 500;
/** An export reads every row, so its transaction gets more than the 5 seconds Prisma allows by default. */
const READ_TRANSACTION = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60_000 } as const;
type Tx = Prisma.TransactionClient;

export function createPrismaResponsesRepository(prisma: PrismaClient): ResponsesRepository {
  function toStored(row: { id: string; submittedAt: Date; answers: unknown; fieldsSnapshot: unknown }): StoredSubmission {
    return {
      id: row.id,
      submittedAt: row.submittedAt,
      answers: parseAnswers(row.answers),
      snapshot: parseSnapshot(row.fieldsSnapshot),
    };
  }

  async function overview(tx: Tx, userId: string, formId: string): Promise<ResponsesOverview | null> {
    const form = await tx.form.findFirst({
      where: { id: formId, userId },
      select: {
        formSlug: { select: { slug: true } },
        fields: { orderBy: { order: "asc" }, select: { id: true, type: true, label: true } },
      },
    });
    if (form === null) {
      return null;
    }
    const aggregate = await tx.submission.aggregate({ where: { formId }, _count: { _all: true }, _max: { submittedAt: true } });
    const pairs =
      // The first appearance of each (fieldId, label, type): earliest submission, then snapshot position.
      await tx.$queryRaw<SnapshotColumnRow[]>`
        SELECT "fieldId", "label", "type" FROM (
          SELECT DISTINCT ON (e.elem->>'id', e.elem->>'label', e.elem->>'type')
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
          ORDER BY e.elem->>'id', e.elem->>'label', e.elem->>'type', s."submittedAt" ASC, s."id" ASC, e.pos ASC
        ) first_seen
        ORDER BY "at" ASC, "submissionId" ASC, "pos" ASC`;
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
  }

  async function* readBatches(tx: Tx, formId: string): AsyncGenerator<StoredSubmission[], void> {
    let cursor: { id: string } | undefined;
    for (;;) {
      const rows = await tx.submission.findMany({
        where: { formId },
        orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
        take: EXPORT_BATCH,
        ...(cursor === undefined ? {} : { cursor, skip: 1 }),
      });
      const last = rows.at(-1);
      if (last === undefined) {
        return;
      }
      yield rows.map(toStored);
      if (rows.length < EXPORT_BATCH) {
        return;
      }
      cursor = { id: last.id };
    }
  }

  return {
    page: (userId, formId, skip, take) =>
      prisma.$transaction(async (tx): Promise<ResponsesSnapshot | null> => {
        const seen = await overview(tx, userId, formId);
        if (seen === null) {
          return null;
        }
        const rows = await tx.submission.findMany({
          where: { formId },
          orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
          skip,
          take,
        });
        return { overview: seen, submissions: rows.map(toStored) };
      }, READ_TRANSACTION),

    readForExport: (userId, formId, consume) =>
      prisma.$transaction(async (tx) => {
        const seen = await overview(tx, userId, formId);
        return seen === null ? null : consume({ overview: seen, batches: readBatches(tx, formId) });
      }, READ_TRANSACTION),
  };
}