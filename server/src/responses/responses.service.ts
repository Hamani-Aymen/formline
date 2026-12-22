import { buildColumns, buildRow, type ResponseColumn, type ResponseRow } from "./columns.js";
import { CSV_BOM, CSV_LINE_END, csvHeaderLine, csvRowLine, SUBMITTED_AT_HEADER } from "./csv.js";
import type { ResponsesRepository } from "./responses.repository.js";

// Responses use cases. Rules only: no HTTP types, no `ApiError`, no Prisma.

/** The most a CSV export may hold, counted in UTF-8 bytes of the whole file (BOM and line ends included). */
export const EXPORT_LIMIT_BYTES = 25 * 1024 * 1024;

export interface ResponsesPage {
  columns: { header: string; type: ResponseColumn["type"] }[];
  rows: ResponseRow[];
  total: number;
  page: number;
  pageSize: number;
  lastSubmittedAt: Date | null;
}

export type ListResult = { kind: "found"; page: ResponsesPage } | { kind: "not-found" };
export type ExportResult =
  | { kind: "found"; fileName: string; csv: string }
  | { kind: "too-large" }
  | { kind: "not-found" };

export interface ResponsesService {
  list(userId: string, formId: string, page: number, pageSize: number): Promise<ListResult>;
  exportCsv(userId: string, formId: string): Promise<ExportResult>;
}

export interface ResponsesServiceOptions {
  /** Test-only: replaces `EXPORT_LIMIT_BYTES`. */
  exportLimitBytes?: number;
}

export function createResponsesService(repository: ResponsesRepository, options: ResponsesServiceOptions = {}): ResponsesService {
  const exportLimit = options.exportLimitBytes ?? EXPORT_LIMIT_BYTES;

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
      // The file is built line by line and its size is counted as it grows, so a form that is too
      // large stops being read at the cap and the response is decided before any byte is sent.
      const result = await repository.readForExport(userId, formId, async ({ overview, batches }): Promise<ExportResult> => {
        const columns = buildColumns(overview.currentFields, overview.snapshotColumns, [SUBMITTED_AT_HEADER]);
        const header = `${CSV_BOM}${csvHeaderLine(columns)}${CSV_LINE_END}`;
        let bytes = Buffer.byteLength(header, "utf8");
        if (bytes > exportLimit) {
          return { kind: "too-large" };
        }
        const parts = [header];
        for await (const batch of batches) {
          for (const submission of batch) {
            const line = `${csvRowLine(buildRow(columns, submission))}${CSV_LINE_END}`;
            bytes += Buffer.byteLength(line, "utf8");
            if (bytes > exportLimit) {
              return { kind: "too-large" };
            }
            parts.push(line);
          }
        }
        return { kind: "found", fileName: `${overview.slug}-responses.csv`, csv: parts.join("") };
      });
      return result ?? { kind: "not-found" };
    },
  };
}
