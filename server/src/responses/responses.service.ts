import { buildColumns, buildRow, type ResponseColumn, type ResponseRow } from "./columns.js";
import { buildCsv, SUBMITTED_AT_HEADER } from "./csv.js";
import type { ResponsesRepository } from "./responses.repository.js";

// Responses use cases. Rules only: no HTTP types, no `ApiError`, no Prisma.

export interface ResponsesPage {
  columns: { header: string; type: ResponseColumn["type"] }[];
  rows: ResponseRow[];
  total: number;
  page: number;
  pageSize: number;
  lastSubmittedAt: Date | null;
}

export type ListResult = { kind: "found"; page: ResponsesPage } | { kind: "not-found" };
export type ExportResult = { kind: "found"; fileName: string; csv: string } | { kind: "not-found" };

export interface ResponsesService {
  list(userId: string, formId: string, page: number, pageSize: number): Promise<ListResult>;
  exportCsv(userId: string, formId: string): Promise<ExportResult>;
}

export function createResponsesService(repository: ResponsesRepository): ResponsesService {
  return {
    async list(userId, formId, page, pageSize) {
      const snapshot = await repository.page(userId, formId, (page - 1) * pageSize, pageSize);
      if (snapshot === null) {
        return { kind: "not-found" };
      }
      const { overview, submissions } = snapshot;
      const columns = buildColumns(overview.currentFields, overview.snapshotColumns, [SUBMITTED_AT_HEADER]);
      return {
        kind: "found",
        page: {
          columns: columns.map((column) => ({ header: column.header, type: column.type })),
          rows: submissions.map((submission) => buildRow(columns, submission)),
          total: overview.total,
          page,
          pageSize,
          lastSubmittedAt: overview.lastSubmittedAt,
        },
      };
    },

    async exportCsv(userId, formId) {
      const snapshot = await repository.all(userId, formId);
      if (snapshot === null) {
        return { kind: "not-found" };
      }
      const { overview, submissions } = snapshot;
      const columns = buildColumns(overview.currentFields, overview.snapshotColumns, [SUBMITTED_AT_HEADER]);
      return {
        kind: "found",
        fileName: `${overview.slug}-responses.csv`,
        csv: buildCsv(
          columns,
          submissions.map((submission) => buildRow(columns, submission)),
        ),
      };
    },
  };
}
