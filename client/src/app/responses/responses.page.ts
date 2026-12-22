import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { readApiFailure } from "../auth/api-types";
import { GENERIC_MESSAGE } from "../auth/error-messages";
import { DRAFT_LINK_NOTE, publicFormPath, type Form } from "../forms/form-types";
import { formatDateTime } from "../forms/format";
import { FormsApi } from "../forms/forms-api";
import { ExportTooLargeError, ResponsesApi } from "./responses-api";
import { formatCell, isNumericColumn, pageCount, type CellValue, type ResponseColumn, type ResponsesPage } from "./responses-table";

export const RESPONSES_PAGE_SIZE = 25;
export const EXPORT_TOO_LARGE_MESSAGE = "This form has too many responses to export as one file.";

/** How long the download link stays valid. Revoking it at once can cancel a download the browser has not started reading. */
export const BLOB_URL_LIFETIME_MS = 30_000;

/** Hands a downloaded file to the browser under the given name. */
function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, BLOB_URL_LIFETIME_MS);
}

type Load = { kind: "loading" } | { kind: "missing" } | { kind: "failed" } | { kind: "ready" };

const SMALL_BUTTON =
  "rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:border-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900 disabled:opacity-50";

@Component({
  selector: "app-responses-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <header class="border-b border-neutral-200">
      <div class="mx-auto flex max-w-5xl items-center justify-between px-6 py-3 text-sm">
        <a routerLink="/dashboard" class="font-medium text-neutral-700 hover:text-neutral-900">← Dashboard</a>
        @if (form(); as current) {
          <a [routerLink]="['/forms', current.id, 'edit']" class="text-neutral-700 hover:text-neutral-900">Edit form</a>
        }
      </div>
    </header>
    <main class="mx-auto max-w-5xl px-6 py-10">
      @switch (load().kind) {
        @case ("loading") {
          <p class="text-neutral-500" role="status">Loading…</p>
        }
        @case ("missing") {
          <p role="alert">This form was not found. <a routerLink="/dashboard" class="underline">Back to the dashboard</a></p>
        }
        @case ("failed") {
          <p role="alert" class="text-red-600">{{ genericMessage }}</p>
        }
        @case ("ready") {
          @if (form(); as current) {
            @if (data(); as responses) {
              <div class="flex flex-wrap items-start justify-between gap-4">
                <h1 class="text-2xl font-semibold tracking-tight">{{ current.title }}</h1>
                @if (responses.total > 0) {
                  <button type="button" [class]="button" [disabled]="exporting()" data-testid="export-csv" (click)="exportCsv()">Export CSV</button>
                }
              </div>

              @if (exportError(); as message) {
                <p role="alert" class="mt-4 text-sm text-red-600" data-testid="export-error">{{ message }}</p>
              }

              <dl class="mt-6 grid grid-cols-2 gap-4 sm:max-w-md">
                <div class="rounded-lg border border-neutral-200 p-4">
                  <dt class="text-xs font-medium uppercase tracking-wide text-neutral-500">Responses</dt>
                  <dd class="mt-1 text-2xl font-semibold" data-testid="total">{{ responses.total }}</dd>
                </div>
                <div class="rounded-lg border border-neutral-200 p-4">
                  <dt class="text-xs font-medium uppercase tracking-wide text-neutral-500">Last response</dt>
                  <dd class="mt-1 text-sm" data-testid="last">{{ lastResponse() }}</dd>
                </div>
              </dl>

              @if (responses.total === 0) {
                <div class="mt-10 rounded-lg border border-dashed border-neutral-300 p-8 text-center" data-testid="empty">
                  <p class="text-neutral-700">No responses yet.</p>
                  <button type="button" [class]="button + ' mt-4'" (click)="copyLink()">{{ copied() ? "Copied" : "Copy link" }}</button>
                  @if (copied() && current.status === "DRAFT") {
                    <p class="mt-3 text-xs text-neutral-500" role="status" data-testid="draft-link-note">{{ draftNote }}</p>
                  }
                </div>
              } @else {
                <div class="mt-8 overflow-x-auto rounded-lg border border-neutral-200">
                  <table class="min-w-full text-left text-sm">
                    <thead class="border-b border-neutral-200 bg-neutral-50 text-xs font-medium uppercase tracking-wide text-neutral-500">
                      <tr>
                        <th scope="col" class="whitespace-nowrap px-4 py-2">Submitted at</th>
                        @for (column of responses.columns; track $index) {
                          <th scope="col" class="whitespace-nowrap px-4 py-2" [class.text-right]="numeric(column)">{{ column.header }}</th>
                        }
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-neutral-100">
                      @for (row of responses.rows; track row.id) {
                        <tr>
                          <td class="whitespace-nowrap px-4 py-2 text-neutral-600">{{ submitted(row.submittedAt) }}</td>
                          @for (value of row.values; track $index; let column = $index) {
                            <td class="max-w-xs px-4 py-2" [class.text-right]="numeric(responses.columns[column])">{{ cell(value) }}</td>
                          }
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>

                <nav class="mt-4 flex items-center justify-between text-sm" aria-label="Pages">
                  <button type="button" [class]="button" [disabled]="responses.page <= 1 || busy()" data-testid="previous" (click)="go(responses.page - 1)">Previous</button>
                  <span class="text-neutral-600" data-testid="page-label">Page {{ responses.page }} of {{ pages() }}</span>
                  <button type="button" [class]="button" [disabled]="responses.page >= pages() || busy()" data-testid="next" (click)="go(responses.page + 1)">Next</button>
                </nav>
              }
            }
          }
        }
      }
    </main>
  `,
})
export class ResponsesPageComponent {
  private readonly formsApi = inject(FormsApi);
  private readonly responsesApi = inject(ResponsesApi);
  private readonly id: string = inject(ActivatedRoute).snapshot.paramMap.get("id") ?? "";

  protected readonly button = SMALL_BUTTON;
  protected readonly genericMessage = GENERIC_MESSAGE;
  protected readonly draftNote = DRAFT_LINK_NOTE;

  protected readonly load = signal<Load>({ kind: "loading" });
  protected readonly form = signal<Form | null>(null);
  protected readonly data = signal<ResponsesPage | null>(null);
  protected readonly busy = signal(false);
  protected readonly copied = signal(false);
  protected readonly exporting = signal(false);
  protected readonly exportError = signal<string | null>(null);

  protected readonly pages = computed(() => {
    const data = this.data();
    return data === null ? 1 : pageCount(data.total, data.pageSize);
  });
  protected readonly lastResponse = computed(() => {
    const last = this.data()?.lastSubmittedAt ?? null;
    return last === null ? "None yet" : formatDateTime(last);
  });

  constructor() {
    void this.fetch(1);
  }

  protected async exportCsv(): Promise<void> {
    const form = this.form();
    if (form === null || this.exporting()) {
      return;
    }
    this.exporting.set(true);
    this.exportError.set(null);
    try {
      saveFile(await this.responsesApi.exportCsv(this.id), `${form.slug}-responses.csv`);
    } catch (error) {
      this.exportError.set(error instanceof ExportTooLargeError ? EXPORT_TOO_LARGE_MESSAGE : GENERIC_MESSAGE);
    } finally {
      this.exporting.set(false);
    }
  }

  protected submitted(iso: string): string {
    return formatDateTime(iso);
  }

  protected cell(value: CellValue): string {
    return formatCell(value);
  }

  protected numeric(column: ResponseColumn | undefined): boolean {
    return column !== undefined && isNumericColumn(column);
  }

  protected async go(page: number): Promise<void> {
    if (this.busy() || page < 1 || page > this.pages()) {
      return;
    }
    this.busy.set(true);
    try {
      this.data.set(await this.responsesApi.list(this.id, page, RESPONSES_PAGE_SIZE));
    } catch {
      this.load.set({ kind: "failed" });
    } finally {
      this.busy.set(false);
    }
  }

  private async fetch(page: number): Promise<void> {
    try {
      const [form, data] = await Promise.all([this.formsApi.get(this.id), this.responsesApi.list(this.id, page, RESPONSES_PAGE_SIZE)]);
      this.form.set(form);
      this.data.set(data);
      this.load.set({ kind: "ready" });
    } catch (error) {
      this.load.set({ kind: readApiFailure(error).code === "NOT_FOUND" ? "missing" : "failed" });
    }
  }

  protected async copyLink(): Promise<void> {
    const form = this.form();
    if (form === null) {
      return;
    }
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${publicFormPath(form.slug)}`);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }
}
