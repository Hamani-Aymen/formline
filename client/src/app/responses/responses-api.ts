import { HttpClient, HttpErrorResponse, HttpParams } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { firstValueFrom } from "rxjs";
import { exportCsvPath, type ResponsesPage } from "./responses-table";

/** The server refused the export because the file would pass its size cap (413 `EXPORT_TOO_LARGE`). */
export class ExportTooLargeError extends Error {
  constructor() {
    super("EXPORT_TOO_LARGE");
    this.name = "ExportTooLargeError";
  }
}

@Injectable({ providedIn: "root" })
export class ResponsesApi {
  private readonly http = inject(HttpClient);

  list(formId: string, page: number, pageSize: number): Promise<ResponsesPage> {
    const params = new HttpParams().set("page", page).set("pageSize", pageSize);
    return firstValueFrom(this.http.get<ResponsesPage>(`/api/forms/${formId}/submissions`, { params }));
  }

  /** The whole CSV. Fetched, not linked, so a refusal can be explained instead of becoming a failed download. */
  async exportCsv(formId: string): Promise<Blob> {
    try {
      return await firstValueFrom(this.http.get(exportCsvPath(formId), { responseType: "blob" }));
    } catch (error) {
      // With a blob response the error body is a Blob too, so the status is what identifies the refusal.
      if (error instanceof HttpErrorResponse && error.status === 413) {
        throw new ExportTooLargeError();
      }
      throw error;
    }
  }
}
