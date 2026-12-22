import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { parseAnswers, parseSnapshot } from "../field-snapshot.js";
import { FIELD_TYPES, type FieldType } from "../field-types.js";
import { packBySize, type SizedRow } from "./batching.js";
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
  /**
   * Newest first by `submittedAt`, then `id`. A batch holds at most `maxRows` submissions and, unless a
   * single submission is larger than that, at most `byteBudget` bytes of stored JSON. A batch is read only
   * when the consumer asks for it, so stopping early stops the reads.
   */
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

/**
 * How an export reads submissions. Memory per export is bounded by `byteBudget` of stored JSON text per
 * batch (a parsed batch is a few times that), not by the row count: a submission can hold up to about
 * 2 MiB of answers and its snapshot up to about 1.5 MiB, so 500 rows alone could be over a gigabyte.
 */
export interface ExportBatching {
  maxRows: number;
  byteBudget: number;
}

export const EXPORT_BATCHING: ExportBatching = { maxRows: 500, byteBudget: 4 * 1024 * 1024 };

/** An export reads every row, so its transaction gets more than the 5 seconds Prisma allows by default. */
const READ_TRANSACTION = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60_000 } as const;
type Tx = Prisma.TransactionClient;

interface SizeRow extends SizedRow {
  id: string;
}

export function createPrismaResponsesRepository(prisma: PrismaClient, batching: ExportBatching = EXPORT_BATCHING): ResponsesRepository {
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

  /** The next `limit` rows after `after` (newest first) with only their id and stored size: no JSON leaves the database. */
  async function readSizes(tx: Tx, formId: string, after: string | null, limit: number): Promise<SizeRow[]> {
    const rows =
      after === null
        ? await tx.$queryRaw<{ id: string; size: number }[]>`
            SELECT "id", (octet_length("answers"::text) + octet_length("fieldsSnapshot"::text)) AS "size"
            FROM "Submission"
            WHERE "formId" = ${formId}::uuid
            ORDER BY "submittedAt" DESC, "id" DESC
            LIMIT ${limit}`
        : await tx.$queryRaw<{ id: string; size: number }[]>`
            SELECT "id", (octet_length("answers"::text) + octet_length("fieldsSnapshot"::text)) AS "size"
            FROM "Submission"
            WHERE "formId" = ${formId}::uuid
              AND ("submittedAt", "id") < (SELECT "submittedAt", "id" FROM "Submission" WHERE "id" = ${after}::uuid)
            ORDER BY "submittedAt" DESC, "id" DESC
            LIMIT ${limit}`;
    return rows.map((row) => ({ id: row.id, size: Number(row.size) }));
  }

  async function* readBatches(tx: Tx, formId: string): AsyncGenerator<StoredSubmission[], void> {
    let after: string | null = null;
    for (;;) {
      const sizes = await readSizes(tx, formId, after, batching.maxRows);
      for (const group of packBySize(sizes, batching.byteBudget, batching.maxRows)) {
        const rows = await tx.submission.findMany({
          where: { id: { in: group.map((row) => row.id) } },
          orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
        });
        yield rows.map(toStored);
      }
      const last = sizes.at(-1);
      if (last === undefined || sizes.length < batching.maxRows) {
        return;
      }
      after = last.id;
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