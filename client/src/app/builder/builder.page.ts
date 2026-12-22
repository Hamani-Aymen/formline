import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, computed, inject, signal } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { readApiFailure, type ApiFailure } from "../auth/api-types";
import { AuthService } from "../auth/auth.service";
import { GENERIC_MESSAGE } from "../auth/error-messages";
import { allowsPlaceholder, isAnswerable, isChoiceType, publicFormPath, type FieldType, type FormStatus } from "../forms/form-types";
import { FormsApi } from "../forms/forms-api";
import { FormFillComponent } from "../public-form/form-fill.component";
import type { PublicField } from "../public-form/answer-checks";
import { BLOCK_TYPES, blockLabel, filterBlockTypes } from "./block-types";
import {
  addField,
  duplicateField,
  fromForm,
  mergeSaved,
  moveField,
  patchField,
  removeField,
  toUpdateBody,
  type EditorState,
} from "./editor-state";
import { describeProblem, describeServerIssue, publishProblems } from "./publish-checks";
import { SaveQueue, type SendResult } from "./save-queue";

export const AUTOSAVE_DELAY_MS = 800;
const MAX_FIELDS = 50;
const MAX_OPTIONS = 50;

export type SaveStatus = "saved" | "unsaved" | "saving" | "blocked" | "error" | "conflict" | "too-large" | "gone" | "session-expired";

export const SAVE_STATUS_TEXT: Readonly<Record<SaveStatus, string>> = {
  saved: "Saved",
  unsaved: "Unsaved changes",
  saving: "Saving…",
  blocked: "Not saved",
  error: "Not saved",
  conflict: "Not saved",
  "too-large": "Not saved",
  gone: "Not saved",
  "session-expired": "Not saved",
};

/** The save states in which the queue is stopped: nothing is sent until the user reloads or retries. */
const HALTED: ReadonlySet<SaveStatus> = new Set<SaveStatus>(["conflict", "error", "gone", "session-expired"]);
/** States in which edits are on screen but will not be sent by themselves, so leaving would discard them. */
const STRANDED: ReadonlySet<SaveStatus> = new Set<SaveStatus>(["blocked", "error", "conflict", "too-large", "gone", "session-expired"]);
/** States in which a closing tab would lose something: stranded edits plus a save that has not finished. */
const UNFINISHED: ReadonlySet<SaveStatus> = new Set<SaveStatus>([...STRANDED, "unsaved", "saving"]);

export const LEAVE_PROMPT = "Your latest changes are not saved. Leave anyway?";

type Load = { kind: "loading" } | { kind: "missing" } | { kind: "failed" } | { kind: "ready" };

function readText(event: Event): string {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    return target.value;
  }
  return "";
}

const FIELD_INPUT =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900";
const SMALL_BUTTON =
  "rounded-md border border-neutral-300 px-2 py-1 text-xs font-medium text-neutral-700 hover:border-neutral-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900 disabled:opacity-40";

@Component({
  selector: "app-builder-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFillComponent, RouterLink],
  template: `
    <header class="sticky top-0 z-10 border-b border-neutral-200 bg-white">
      <div class="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-6 py-3 text-sm">
        <a routerLink="/dashboard" class="font-medium text-neutral-700 hover:text-neutral-900">← Dashboard</a>
        @if (load().kind === "ready") {
          <div class="flex flex-wrap items-center gap-3">
            <span class="text-neutral-500" role="status" data-testid="save-status">{{ statusText() }}</span>
            <button type="button" [class]="smallButton" [attr.aria-pressed]="previewing()" (click)="previewing.set(!previewing())">
              {{ previewing() ? "Edit" : "Preview" }}
            </button>
            @if (savedStatus() === "PUBLISHED") {
              <button type="button" [class]="smallButton" (click)="copyLink()">{{ copied() ? "Copied" : "Copy public link" }}</button>
              @if (!isCanonical()) {
                <button type="button" [class]="smallButton" data-testid="unpublish" [disabled]="halted()" (click)="unpublish()">Unpublish</button>
              }
            } @else {
              <button
                type="button"
                class="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-40"
                data-testid="publish"
                [disabled]="halted()"
                (click)="publish()"
              >
                Publish
              </button>
            }
          </div>
        }
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-6 py-10">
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
          @if (status() === "conflict") {
            <div role="alert" class="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p>
                The saved version of this form has changed since you opened it. This can happen when the form is open in another tab, or
                after a save that did not finish. Your edits below are not saved. Reload to continue from the saved version.
              </p>
              <button type="button" [class]="smallButton + ' mt-2'" data-testid="reload" (click)="reload()">Reload</button>
            </div>
          }
          @if (status() === "session-expired") {
            <div role="alert" class="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="session-expired">
              <p>
                Your session has ended, so your latest changes are not saved. They are kept on this page. Sign in again
                (<a href="/login" target="_blank" rel="noopener" class="underline">open the sign-in page in a new tab</a>), then come back and try again.
              </p>
              @if (sessionNote(); as note) {
                <p class="mt-2" data-testid="session-note">{{ note }}</p>
              }
              <button type="button" [class]="smallButton + ' mt-2'" data-testid="recheck-session" [disabled]="checkingSession()" (click)="recheckSession()">
                Try again
              </button>
            </div>
          }
          @if (status() === "too-large") {
            <p role="alert" class="mb-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              This form is too large to save. Remove some blocks or options.
            </p>
          }
          @if (status() === "gone") {
            <p role="alert" class="mb-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              This form no longer exists. <a routerLink="/dashboard" class="underline">Back to the dashboard</a>
            </p>
          }
          @if (status() === "error") {
            <div role="alert" class="mb-6 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <p>{{ errorMessage() }}</p>
              <button type="button" [class]="smallButton + ' mt-2'" data-testid="retry" (click)="retry()">Try again</button>
            </div>
          }
          @if (status() === "blocked" && blockedMessages().length > 0) {
            <div role="alert" class="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="blocked">
              <p class="font-medium">
                {{ state().status === "PUBLISHED" ? "These changes are not saved yet. Fix the following to save them:" : "This draft is not saved yet. Fix the following to save it:" }}
              </p>
              <ul class="mt-1 list-disc pl-5">
                @for (message of blockedMessages(); track $index) {
                  <li>{{ message }}</li>
                }
              </ul>
            </div>
          }

          @if (publishProblemMessages().length > 0) {
            <div role="alert" class="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="publish-problems">
              <p class="font-medium">Fix the following to publish:</p>
              <ul class="mt-1 list-disc pl-5">
                @for (message of publishProblemMessages(); track $index) {
                  <li>{{ message }}</li>
                }
              </ul>
            </div>
          }

          @if (previewing()) {
            <app-form-fill [title]="state().title" [description]="state().description || null" [fields]="previewFields()" [preview]="true" />
          } @else {
            <section class="space-y-10">
              <div class="space-y-3">
                <input
                  type="text"
                  id="form-title"
                  maxlength="200"
                  aria-label="Form title"
                  placeholder="Form title"
                  class="w-full border-0 border-b border-transparent px-0 py-1 text-3xl font-semibold tracking-tight placeholder:text-neutral-300 hover:border-neutral-200 focus:border-neutral-400 focus:outline-none"
                  [value]="state().title"
                  (input)="setTitle($event)"
                />
                <textarea
                  id="form-description"
                  rows="2"
                  maxlength="2000"
                  aria-label="Form description"
                  placeholder="Add a description"
                  class="w-full resize-none border-0 border-b border-transparent px-0 py-1 text-neutral-600 placeholder:text-neutral-300 hover:border-neutral-200 focus:border-neutral-400 focus:outline-none"
                  [value]="state().description"
                  (input)="setDescription($event)"
                ></textarea>
              </div>

              <ol class="space-y-4">
                @for (field of state().fields; track field.key; let index = $index; let first = $first; let last = $last) {
                  <li class="rounded-lg border border-neutral-200 p-4" [attr.data-testid]="'block-' + index">
                    <div class="mb-3 flex items-center justify-between gap-2">
                      <span class="text-xs font-medium uppercase tracking-wide text-neutral-500">{{ typeLabel(field.type) }}</span>
                      <div class="flex gap-1">
                        <button type="button" [class]="smallButton" [disabled]="first" [attr.aria-label]="'Move block ' + (index + 1) + ' up'" (click)="move(field.key, -1)">Up</button>
                        <button type="button" [class]="smallButton" [disabled]="last" [attr.aria-label]="'Move block ' + (index + 1) + ' down'" (click)="move(field.key, 1)">Down</button>
                        <button type="button" [class]="smallButton" [disabled]="atFieldLimit()" [attr.aria-label]="'Duplicate block ' + (index + 1)" (click)="duplicate(field.key)">Duplicate</button>
                        <button type="button" [class]="smallButton" [attr.aria-label]="'Delete block ' + (index + 1)" (click)="remove(field.key)">Delete</button>
                      </div>
                    </div>

                    <input
                      type="text"
                      maxlength="300"
                      [class]="fieldInput"
                      [id]="'label-' + field.key"
                      [attr.aria-label]="'Label of block ' + (index + 1)"
                      [attr.placeholder]="field.type === 'HEADING' ? 'Heading' : 'Question'"
                      [value]="field.label"
                      (input)="setLabel(field.key, $event)"
                    />

                    @if (hasPlaceholder(field.type)) {
                      <input
                        type="text"
                        maxlength="200"
                        [class]="fieldInput + ' mt-2'"
                        [attr.aria-label]="'Placeholder of block ' + (index + 1)"
                        placeholder="Placeholder (optional)"
                        [value]="field.placeholder"
                        (input)="setPlaceholder(field.key, $event)"
                      />
                    }

                    @if (hasOptions(field.type)) {
                      <ul class="mt-3 space-y-2">
                        @for (option of field.options; track $index; let optionIndex = $index) {
                          <li class="flex gap-2">
                            <input
                              type="text"
                              maxlength="200"
                              [class]="fieldInput"
                              [attr.aria-label]="'Option ' + (optionIndex + 1) + ' of block ' + (index + 1)"
                              placeholder="Option"
                              [value]="option"
                              (input)="setOption(field.key, optionIndex, $event)"
                            />
                            <button type="button" [class]="smallButton" [attr.aria-label]="'Remove option ' + (optionIndex + 1) + ' of block ' + (index + 1)" (click)="removeOption(field.key, optionIndex)">Remove</button>
                          </li>
                        }
                      </ul>
                      <button type="button" [class]="smallButton + ' mt-2'" [disabled]="field.options.length >= maxOptions" (click)="addOption(field.key)">Add option</button>
                    }

                    @if (answerable(field.type)) {
                      <label class="mt-3 flex items-center gap-2 text-sm">
                        <input type="checkbox" [checked]="field.required" (change)="setRequired(field.key, $event)" />
                        Required
                      </label>
                    }
                  </li>
                }
              </ol>

              <div class="relative">
                <div class="flex gap-2">
                  <input
                    type="text"
                    id="add-block"
                    aria-label="Add a block"
                    placeholder="Type / to add a block"
                    autocomplete="off"
                    class="w-full rounded-md border border-dashed border-neutral-300 px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900"
                    [value]="menuInput()"
                    [disabled]="atFieldLimit()"
                    (input)="onMenuInput($event)"
                    (keydown)="onMenuKey($event)"
                  />
                  <button type="button" [class]="smallButton" [disabled]="atFieldLimit()" data-testid="add-block" (click)="toggleMenu()">+ Add block</button>
                </div>
                @if (atFieldLimit()) {
                  <p class="mt-1 text-xs text-neutral-500">A form can have up to {{ maxFields }} blocks.</p>
                }
                @if (menuOpen()) {
                  <ul role="listbox" aria-label="Blocks" class="absolute z-10 mt-1 w-full rounded-md border border-neutral-200 bg-white py-1 shadow-sm" data-testid="block-menu">
                    @for (block of menuResults(); track block.type) {
                      <li role="option" [attr.aria-selected]="false">
                        <button type="button" class="flex w-full items-baseline justify-between gap-4 px-3 py-2 text-left text-sm hover:bg-neutral-50 focus-visible:bg-neutral-50 focus-visible:outline-none" (click)="add(block.type)">
                          <span class="font-medium">{{ block.label }}</span>
                          <span class="text-neutral-500">{{ block.hint }}</span>
                        </button>
                      </li>
                    } @empty {
                      <li class="px-3 py-2 text-sm text-neutral-500">No matching block.</li>
                    }
                  </ul>
                }
              </div>

              <div class="space-y-2">
                <label for="thank-you" class="block text-sm font-medium">Thank-you message</label>
                <textarea
                  id="thank-you"
                  rows="2"
                  maxlength="2000"
                  [class]="fieldInput"
                  [value]="state().thankYouMessage"
                  (input)="setThankYou($event)"
                ></textarea>
              </div>
            </section>
          }
        }
      }
    </main>
  `,
})
export class BuilderPage implements OnDestroy {
  private readonly api = inject(FormsApi);
  private readonly auth = inject(AuthService);
  private readonly id: string = inject(ActivatedRoute).snapshot.paramMap.get("id") ?? "";

  protected readonly genericMessage = GENERIC_MESSAGE;
  protected readonly fieldInput = FIELD_INPUT;
  protected readonly smallButton = SMALL_BUTTON;
  protected readonly maxFields = MAX_FIELDS;
  protected readonly maxOptions = MAX_OPTIONS;

  protected readonly load = signal<Load>({ kind: "loading" });
  protected readonly state = signal<EditorState>({
    title: "",
    description: "",
    thankYouMessage: "",
    status: "DRAFT",
    updatedAt: "",
    fields: [],
  });
  /** The status the server last confirmed. The header follows this, not the edit that is still pending. */
  protected readonly savedStatus = signal<FormStatus>("DRAFT");
  /** Set when Publish was refused; the list then follows the edits until the form is published. */
  private readonly publishAttempted = signal(false);
  /** Why the server refused the last publish, for a refusal the local checks did not predict. */
  private readonly publishRefusal = signal<string[]>([]);
  protected readonly slug = signal("");
  protected readonly isCanonical = signal(false);
  protected readonly status = signal<SaveStatus>("saved");
  protected readonly blockedMessages = signal<string[]>([]);
  /** What the last session check found, shown under the session-ended message. */
  protected readonly sessionNote = signal<string | null>(null);
  protected readonly checkingSession = signal(false);
  protected readonly errorMessage = signal(GENERIC_MESSAGE);
  protected readonly previewing = signal(false);
  protected readonly copied = signal(false);
  protected readonly menuOpen = signal(false);
  protected readonly menuInput = signal("");

  protected readonly halted = computed(() => HALTED.has(this.status()));
  protected readonly publishProblemMessages = computed(() =>
    this.publishAttempted() && this.savedStatus() === "DRAFT" ? this.listPublishProblems() : [],
  );
  protected readonly statusText = computed(() => SAVE_STATUS_TEXT[this.status()]);
  protected readonly atFieldLimit = computed(() => this.state().fields.length >= MAX_FIELDS);
  protected readonly menuResults = computed(() => {
    const text = this.menuInput();
    return filterBlockTypes(text.startsWith("/") ? text.slice(1) : "");
  });
  protected readonly previewFields = computed<PublicField[]>(() =>
    this.state().fields.map((field) => ({
      id: field.key,
      type: field.type,
      label: field.label,
      placeholder: field.placeholder === "" ? null : field.placeholder,
      required: field.required,
      options: isChoiceType(field.type) ? field.options : null,
    })),
  );

  private readonly queue = new SaveQueue(() => this.send());
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Set when the page is torn down, so a request that was already out cannot save on its behalf. */
  private destroyed = false;
  /** Counts edits, so a finished save can tell whether more typing happened while it ran. */
  private version = 0;

  constructor() {
    void this.fetch();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.clearTimer();
    if (this.status() === "unsaved") {
      void this.queue.request();
    }
  }

  /** True when leaving the page would discard edits that nothing is going to send. */
  hasStrandedEdits(): boolean {
    const status = this.status();
    // An invalid edit stays "unsaved" until the autosave runs and refuses it, so check it now.
    return STRANDED.has(status) || (status === "unsaved" && this.blockingProblems().length > 0);
  }

  @HostListener("window:beforeunload", ["$event"])
  protected warnBeforeUnload(event: BeforeUnloadEvent): void {
    if (UNFINISHED.has(this.status())) {
      event.preventDefault();
    }
  }

  protected typeLabel(type: FieldType): string {
    return blockLabel(type);
  }

  protected hasPlaceholder(type: FieldType): boolean {
    return allowsPlaceholder(type);
  }

  protected hasOptions(type: FieldType): boolean {
    return isChoiceType(type);
  }

  protected answerable(type: FieldType): boolean {
    return isAnswerable(type);
  }

  // ---- Loading -------------------------------------------------------------------------------

  private async fetch(): Promise<void> {
    this.load.set({ kind: "loading" });
    try {
      const form = await this.api.get(this.id);
      this.state.set(fromForm(form));
      this.slug.set(form.slug);
      this.isCanonical.set(form.isCanonical);
      this.savedStatus.set(form.status);
      this.publishAttempted.set(false);
      this.status.set("saved");
      this.blockedMessages.set([]);
      this.load.set({ kind: "ready" });
    } catch (error) {
      this.load.set({ kind: readApiFailure(error).code === "NOT_FOUND" ? "missing" : "failed" });
    }
  }

  protected reload(): void {
    this.clearTimer();
    this.queue.resume();
    void this.fetch();
  }

  // ---- Editing -------------------------------------------------------------------------------

  private edit(change: (state: EditorState) => EditorState): void {
    this.state.update(change);
    this.version += 1;
    // After a conflict, a missing form or a failed save the queue is halted, so these states stay
    // on screen (with the local edits visible) until the user reloads or retries.
    if (this.halted()) {
      return;
    }
    this.status.set("unsaved");
    this.scheduleSave();
  }

  protected setTitle(event: Event): void {
    const title = readText(event);
    this.edit((state) => ({ ...state, title }));
  }

  protected setDescription(event: Event): void {
    const description = readText(event);
    this.edit((state) => ({ ...state, description }));
  }

  protected setThankYou(event: Event): void {
    const thankYouMessage = readText(event);
    this.edit((state) => ({ ...state, thankYouMessage }));
  }

  protected setLabel(key: string, event: Event): void {
    const label = readText(event);
    this.edit((state) => patchField(state, key, { label }));
  }

  protected setPlaceholder(key: string, event: Event): void {
    const placeholder = readText(event);
    this.edit((state) => patchField(state, key, { placeholder }));
  }

  protected setRequired(key: string, event: Event): void {
    const required = event.target instanceof HTMLInputElement && event.target.checked;
    this.edit((state) => patchField(state, key, { required }));
  }

  protected setOption(key: string, index: number, event: Event): void {
    const value = readText(event);
    this.edit((state) => {
      const field = state.fields.find((candidate) => candidate.key === key);
      return field === undefined ? state : patchField(state, key, { options: field.options.map((option, i) => (i === index ? value : option)) });
    });
  }

  protected addOption(key: string): void {
    this.edit((state) => {
      const field = state.fields.find((candidate) => candidate.key === key);
      return field === undefined || field.options.length >= MAX_OPTIONS ? state : patchField(state, key, { options: [...field.options, ""] });
    });
  }

  protected removeOption(key: string, index: number): void {
    this.edit((state) => {
      const field = state.fields.find((candidate) => candidate.key === key);
      return field === undefined ? state : patchField(state, key, { options: field.options.filter((_, i) => i !== index) });
    });
  }

  protected move(key: string, direction: -1 | 1): void {
    this.edit((state) => moveField(state, key, direction));
  }

  protected duplicate(key: string): void {
    this.edit((state) => (state.fields.length >= MAX_FIELDS ? state : duplicateField(state, key)));
  }

  protected remove(key: string): void {
    this.edit((state) => removeField(state, key));
  }

  // ---- The block menu ------------------------------------------------------------------------

  protected toggleMenu(): void {
    this.menuInput.set(this.menuOpen() ? "" : "/");
    this.menuOpen.set(!this.menuOpen());
  }

  protected onMenuInput(event: Event): void {
    const text = readText(event);
    this.menuInput.set(text);
    this.menuOpen.set(text.startsWith("/"));
  }

  protected onMenuKey(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      this.closeMenu();
      return;
    }
    if (event.key === "Enter" && this.menuOpen()) {
      event.preventDefault();
      const first = this.menuResults()[0];
      if (first !== undefined) {
        this.add(first.type);
      }
    }
  }

  protected add(type: FieldType): void {
    if (BLOCK_TYPES.every((block) => block.type !== type)) {
      return;
    }
    this.edit((state) => (state.fields.length >= MAX_FIELDS ? state : addField(state, type)));
    this.closeMenu();
  }

  private closeMenu(): void {
    this.menuOpen.set(false);
    this.menuInput.set("");
  }

  // ---- Publishing ----------------------------------------------------------------------------

  protected publish(): void {
    // A halted queue cannot send anything; changing the status now would only make the screen untrue.
    if (this.halted()) {
      return;
    }
    this.publishRefusal.set([]);
    if (this.currentProblems().length > 0) {
      this.publishAttempted.set(true);
      return;
    }
    this.edit((state) => ({ ...state, status: "PUBLISHED" }));
    this.saveNow();
  }

  protected unpublish(): void {
    if (this.isCanonical() || this.halted()) {
      return;
    }
    this.edit((state) => ({ ...state, status: "DRAFT" }));
    this.saveNow();
  }

  protected async copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${publicFormPath(this.slug())}`);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.copied.set(false);
    }
  }

  // ---- Saving --------------------------------------------------------------------------------

  private scheduleSave(): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.queue.request();
    }, AUTOSAVE_DELAY_MS);
  }

  private saveNow(): void {
    this.clearTimer();
    void this.queue.request();
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Asks the server whether the session works again; only then is the save tried, so edits are never sent blind. */
  protected async recheckSession(): Promise<void> {
    if (this.checkingSession()) {
      return;
    }
    this.checkingSession.set(true);
    this.sessionNote.set(null);
    const result = await this.auth.verifySession();
    // The user may have confirmed leaving while the check was out: nothing may be saved for a page that is gone.
    if (this.destroyed || this.status() !== "session-expired") {
      return;
    }
    this.checkingSession.set(false);
    switch (result.kind) {
      case "active":
        if (result.user.id !== this.auth.user()?.id) {
          // Another account is signed in now (for example in another tab). The edits stay; nothing is sent.
          this.sessionNote.set("A different account is signed in now. Sign in with the account that owns this form, then try again.");
          return;
        }
        this.retry();
        return;
      case "signed-out":
        this.sessionNote.set("You are still signed out.");
        return;
      case "unreachable":
        this.sessionNote.set("Cannot reach the server. Try again in a moment.");
        return;
      default: {
        const unreachable: never = result;
        return unreachable;
      }
    }
  }

  protected retry(): void {
    this.queue.resume();
    this.status.set("unsaved");
    this.saveNow();
  }

  private listPublishProblems(): string[] {
    const local = this.currentProblems();
    return local.length > 0 ? local : this.publishRefusal();
  }

  /** Problems that stop a save: a blank title always, and the publish checks while the form is published. */
  private currentProblems(): string[] {
    const state = this.state();
    const messages: string[] = [];
    if (state.title.trim() === "") {
      messages.push("Add a title.");
    }
    messages.push(...publishProblems(state.fields).map(describeProblem));
    return messages;
  }

  private blockingProblems(): string[] {
    const state = this.state();
    if (state.status === "PUBLISHED") {
      return this.currentProblems();
    }
    return state.title.trim() === "" ? ["Add a title."] : [];
  }

  private async send(): Promise<SendResult> {
    const problems = this.blockingProblems();
    if (problems.length > 0) {
      // The edit stays local and visible; the next edit that fixes it saves everything.
      this.blockedMessages.set(problems);
      this.status.set("blocked");
      return "ok";
    }

    const sent = this.state();
    const sentVersion = this.version;
    const sentKeys = sent.fields.map((field) => field.key);
    this.status.set("saving");
    this.blockedMessages.set([]);
    try {
      const saved = await this.api.save(this.id, toUpdateBody(sent));
      this.state.update((current) => mergeSaved(current, sentKeys, saved));
      this.savedStatus.set(saved.status);
      if (saved.status === "PUBLISHED") {
        this.publishAttempted.set(false);
      }
      this.status.set(this.version === sentVersion ? "saved" : "unsaved");
      return "ok";
    } catch (error) {
      return this.handleSaveFailure(readApiFailure(error), sent.status);
    }
  }

  private handleSaveFailure(failure: ApiFailure, sentStatus: FormStatus): SendResult {
    switch (failure.code) {
      case "VALIDATION_FAILED": {
        const messages = failure.fields.map(describeServerIssue);
        if (sentStatus === "PUBLISHED" && this.savedStatus() === "DRAFT") {
          // The publish was refused. Go back to the draft, or every later save would be a refused
          // publish too and the other edits could never be saved.
          this.state.update((current) => ({ ...current, status: "DRAFT" }));
          this.publishRefusal.set(messages.length > 0 ? messages : [GENERIC_MESSAGE]);
          this.publishAttempted.set(true);
          this.blockedMessages.set([]);
          this.status.set("unsaved");
          this.scheduleSave();
          return "ok";
        }
        // Not a halt: the next edit that fixes the listed problems saves everything.
        this.blockedMessages.set(messages.length > 0 ? messages : [GENERIC_MESSAGE]);
        this.status.set("blocked");
        return "ok";
      }
      case "FORM_CONFLICT":
        this.status.set("conflict");
        return "halt";
      case "NOT_FOUND":
        this.status.set("gone");
        return "halt";
      case "UNAUTHENTICATED":
        // The edits stay on screen. The sign-in redirect is switched off for this request.
        this.sessionNote.set(null);
        this.status.set("session-expired");
        return "halt";
      case "PAYLOAD_TOO_LARGE":
        // Not a halt: the next edit may make the form small enough, and it is tried again.
        this.status.set("too-large");
        return "ok";
      case "NETWORK":
        this.errorMessage.set("Cannot reach the server. Your changes are kept here and are not saved yet.");
        this.status.set("error");
        return "halt";
      default:
        this.errorMessage.set(GENERIC_MESSAGE);
        this.status.set("error");
        return "halt";
    }
  }
}
