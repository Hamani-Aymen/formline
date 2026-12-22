import { buildColumns, buildRow, type ResponseColumn, type ResponseRow } from "./columns.js";
import { buildCsv } from "./csv.js";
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
      const overview = await repository.overview(userId, formId);
      if (overview === null) {
        return { kind: "not-found" };
      }
      const columns = buildColumns(overview.currentFields, overview.snapshotColumns);
      const stored = await repository.page(formId, (page - 1) * pageSize, pageSize);
      return {
        kind: "found",
        page: {
          columns: columns.map((column) => ({ header: column.header, type: column.type })),
          rows: stored.map((submission) => buildRow(columns, submission)),
          total: overview.total,
          page,
          pageSize,
          lastSubmittedAt: overview.lastSubmittedAt,
        },
      };
    },

    async exportCsv(userId, formId) {
      const overview = await repository.overview(userId, formId);
      if (overview === null) {
        return { kind: "not-found" };
      }
      const columns = buildColumns(overview.currentFields, overview.snapshotColumns);
      const stored = await repository.all(formId);
      return {
        kind: "found",
        fileName: `${overview.slug}-responses.csv`,
        csv: buildCsv(
          columns,
          stored.map((submission) => buildRow(columns, submission)),
        ),
      };
    },
  };
}
