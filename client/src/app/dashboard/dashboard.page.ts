import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { readApiFailure } from "../auth/api-types";
import { AuthService } from "../auth/auth.service";
import { GENERIC_MESSAGE } from "../auth/error-messages";
import { DRAFT_LINK_NOTE, publicFormPath, type FormSummary } from "../forms/form-types";
import { FormsApi } from "../forms/forms-api";
import { formatDateTime } from "../forms/format";

const SMALL_BUTTON =
  "rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:border-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900 disabled:opacity-50";

type Load = "loading" | "ready" | "failed";

/** How long "Copied" shows. A draft keeps it (and its note) longer so the note can be read. */
const COPIED_MS = 2000;
const DRAFT_NOTE_MS = 6000;

@Component({
  selector: "app-dashboard-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <header class="border-b border-neutral-200">
      <div class="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
        <span class="text-base font-semibold tracking-tight">Formline</span>
        <div class="flex items-center gap-4 text-sm">
          <span class="text-neutral-600">{{ auth.user()?.email }}</span>
          @if (error(); as message) {
            <p role="alert" class="text-red-600">{{ message }}</p>
          }
          <button
            type="button"
            class="rounded-md border border-neutral-300 px-3 py-1.5 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-60"
            [disabled]="busy()"
            (click)="logout()"
          >
            Logout
          </button>
        </div>
      </div>
    </header>
    <main class="mx-auto max-w-4xl px-6 py-10">
      <div class="flex items-center justify-between">
        <h1 class="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <button
          type="button"
          class="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
          data-testid="new-form"
          (click)="openNewForm()"
        >
          + New Form
        </button>
      </div>

      @if (creating()) {
        <form class="mt-6 flex flex-wrap items-end gap-3 rounded-lg border border-neutral-200 p-4" (submit)="createForm($event)">
          <div class="min-w-64 flex-1">
            <label for="new-form-title" class="block text-sm font-medium">Form title</label>
            <input
              id="new-form-title"
              type="text"
              maxlength="200"
              autocomplete="off"
              class="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900"
              [value]="newTitle()"
              (input)="setNewTitle($event)"
            />
          </div>
          <button type="submit" class="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60" [disabled]="busy()" data-testid="create-form">
            Create
          </button>
          <button type="button" [class]="smallButton + ' py-2'" [disabled]="busy()" data-testid="skip-title" (click)="createUntitled()">
            Skip
          </button>
          <button type="button" [class]="smallButton + ' py-2'" (click)="creating.set(false)">Cancel</button>
        </form>
      }

      @if (actionError(); as message) {
        <p role="alert" class="mt-4 text-sm text-red-600">{{ message }}</p>
      }

      <section class="mt-8" aria-label="Your forms">
        @switch (load()) {
          @case ("loading") {
            <p class="text-neutral-500" role="status">Loading…</p>
          }
          @case ("failed") {
            <p role="alert" class="text-red-600">{{ genericMessage }}</p>
          }
          @case ("ready") {
            @if (forms().length === 0) {
              <p class="text-neutral-600" data-testid="empty">You have no forms yet.</p>
            } @else {
              <ul class="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
                @for (form of forms(); track form.id) {
                  <li class="flex flex-wrap items-center justify-between gap-3 px-4 py-3" [attr.data-testid]="'form-' + form.id">
                    <div class="min-w-0">
                      <p class="truncate font-medium">{{ form.title }}</p>
                      <p class="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-neutral-500">
                        <span
                          class="rounded-full border px-2 py-0.5 font-medium"
                          [class.border-neutral-900]="form.status === 'PUBLISHED'"
                          [class.text-neutral-900]="form.status === 'PUBLISHED'"
                          [class.border-neutral-300]="form.status === 'DRAFT'"
                        >
                          {{ form.status === "PUBLISHED" ? "Published" : "Draft" }}
                        </span>
                        <span>{{ form.responseCount }} {{ form.responseCount === 1 ? "response" : "responses" }}</span>
                        <span>Updated {{ updated(form) }}</span>
                      </p>
                    </div>
                    <div class="flex flex-wrap gap-1.5">
                      <a [class]="smallButton" [routerLink]="['/forms', form.id, 'edit']">Edit</a>
                      <a [class]="smallButton" [routerLink]="['/forms', form.id, 'responses']">Responses</a>
                      <button type="button" [class]="smallButton" (click)="copyLink(form)">{{ copiedId() === form.id ? "Copied" : "Copy Link" }}</button>
                      <button type="button" [class]="smallButton" [disabled]="busy()" (click)="duplicate(form)">Duplicate</button>
                      @if (!form.isCanonical) {
                        @if (confirmingId() === form.id) {
                          <button type="button" [class]="smallButton + ' border-red-300 text-red-700'" [disabled]="busy()" data-testid="confirm-delete" (click)="remove(form)">Confirm delete</button>
                          <button type="button" [class]="smallButton" (click)="confirmingId.set(null)">Cancel</button>
                        } @else {
                          <button type="button" [class]="smallButton" data-testid="delete" (click)="confirmingId.set(form.id)">Delete</button>
                        }
                      }
                    </div>
                    @if (copiedId() === form.id && form.status === "DRAFT") {
                      <p class="w-full text-xs text-neutral-500" role="status" data-testid="draft-link-note">{{ draftNote }}</p>
                    }
                  </li>
                }
              </ul>
            }
          }
        }
      </section>
    </main>
  `,
})
export class DashboardPage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly api = inject(FormsApi);

  protected readonly smallButton = SMALL_BUTTON;
  protected readonly genericMessage = GENERIC_MESSAGE;
  protected readonly draftNote = DRAFT_LINK_NOTE;

  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  protected readonly load = signal<Load>("loading");
  protected readonly forms = signal<FormSummary[]>([]);
  protected readonly creating = signal(false);
  protected readonly newTitle = signal("");
  protected readonly actionError = signal<string | null>(null);
  protected readonly confirmingId = signal<string | null>(null);
  protected readonly copiedId = signal<string | null>(null);

  constructor() {
    void this.refresh();
  }

  protected updated(form: FormSummary): string {
    return formatDateTime(form.updatedAt);
  }

  private async refresh(): Promise<void> {
    try {
      this.forms.set(await this.api.list());
      this.load.set("ready");
    } catch {
      this.load.set("failed");
    }
  }

  async logout(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.logout();
    } catch {
      // The server session may still be alive, so the UI stays signed in and says so.
      this.error.set(GENERIC_MESSAGE);
      this.busy.set(false);
      return;
    }
    this.busy.set(false);
    await this.router.navigateByUrl("/login");
  }

  protected openNewForm(): void {
    this.newTitle.set("");
    this.actionError.set(null);
    this.creating.set(true);
  }

  protected setNewTitle(event: Event): void {
    this.newTitle.set(event.target instanceof HTMLInputElement ? event.target.value : "");
  }

  protected async createForm(event: Event): Promise<void> {
    event.preventDefault();
    const title = this.newTitle().trim();
    await this.create(title === "" ? undefined : title);
  }

  /** Plan P18: the title prompt can be skipped; the server then names the form "Untitled form". */
  protected async createUntitled(): Promise<void> {
    await this.create(undefined);
  }

  private async create(title: string | undefined): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.actionError.set(null);
    try {
      const form = await this.api.create(title);
      await this.router.navigate(["/forms", form.id, "edit"]);
    } catch (error) {
      this.actionError.set(this.failureText(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async duplicate(form: FormSummary): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await this.api.duplicate(form.id);
      await this.refresh();
    } catch (error) {
      this.actionError.set(this.failureText(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(form: FormSummary): Promise<void> {
    if (this.busy() || form.isCanonical) {
      return;
    }
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await this.api.remove(form.id);
      this.confirmingId.set(null);
      this.forms.update((forms) => forms.filter((candidate) => candidate.id !== form.id));
    } catch (error) {
      this.actionError.set(this.failureText(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async copyLink(form: FormSummary): Promise<void> {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${publicFormPath(form.slug)}`);
      this.copiedId.set(form.id);
      setTimeout(() => {
        if (this.copiedId() === form.id) {
          this.copiedId.set(null);
        }
      }, form.status === "DRAFT" ? DRAFT_NOTE_MS : COPIED_MS);
    } catch {
      this.copiedId.set(null);
    }
  }

  private failureText(error: unknown): string {
    const code = readApiFailure(error).code;
    if (code === "NETWORK") {
      return "Cannot reach the server. Check your connection and try again.";
    }
    if (code === "CANONICAL_FORM_PROTECTED") {
      return "This form is protected and cannot be deleted.";
    }
    return GENERIC_MESSAGE;
  }
}
