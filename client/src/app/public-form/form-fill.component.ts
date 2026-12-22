import { ChangeDetectionStrategy, Component, input, output, signal } from "@angular/core";
import { checkAnswers, type AnswerValue, type DraftValue, type Drafts, type PublicField } from "./answer-checks";

const INPUT_CLASS =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900";

/** What a number input reports when it holds text that is not a number, such as "12e". The browser hides it as "". */
const NOT_A_NUMBER = "not a number";

function readValue(event: Event): string {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return target.value;
  }
  return "";
}

/**
 * The form as a respondent sees it. Used by the public page and by the builder's preview. It
 * validates inline and emits the answers; it never talks to the server.
 */
@Component({
  selector: "app-form-fill",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="space-y-8" novalidate (submit)="submit($event)">
      <header class="space-y-2">
        <h1 class="text-3xl font-semibold tracking-tight">{{ title() }}</h1>
        @if (description()) {
          <p class="whitespace-pre-line text-neutral-600">{{ description() }}</p>
        }
      </header>

      @for (field of fields(); track field.id) {
        @let message = messageFor(field.id);
        @if (field.type === "HEADING") {
          <h2 class="pt-2 text-xl font-semibold tracking-tight">{{ field.label }}</h2>
        } @else {
          <div class="space-y-2">
            <label class="block text-sm font-medium" [attr.for]="'fill-' + field.id" [id]="'fill-label-' + field.id">
              {{ field.label }}
              @if (field.required) {
                <span aria-hidden="true" class="text-neutral-500">*</span>
                <span class="sr-only">(required)</span>
              }
            </label>

            @switch (field.type) {
              @case ("SHORT_TEXT") {
                <input
                  type="text"
                  [id]="'fill-' + field.id"
                  [class]="inputClass"
                  [attr.placeholder]="field.placeholder"
                  [disabled]="busy()"
                  [attr.aria-invalid]="message ? 'true' : null"
                  [attr.aria-describedby]="message ? 'fill-error-' + field.id : null"
                  (input)="setText(field.id, $event)"
                />
              }
              @case ("LONG_TEXT") {
                <textarea
                  rows="4"
                  [id]="'fill-' + field.id"
                  [class]="inputClass"
                  [attr.placeholder]="field.placeholder"
                  [disabled]="busy()"
                  [attr.aria-invalid]="message ? 'true' : null"
                  [attr.aria-describedby]="message ? 'fill-error-' + field.id : null"
                  (input)="setText(field.id, $event)"
                ></textarea>
              }
              @case ("EMAIL") {
                <input
                  type="email"
                  autocomplete="email"
                  [id]="'fill-' + field.id"
                  [class]="inputClass"
                  [attr.placeholder]="field.placeholder"
                  [disabled]="busy()"
                  [attr.aria-invalid]="message ? 'true' : null"
                  [attr.aria-describedby]="message ? 'fill-error-' + field.id : null"
                  (input)="setText(field.id, $event)"
                />
              }
              @case ("NUMBER") {
                <input
                  type="number"
                  inputmode="decimal"
                  step="any"
                  [id]="'fill-' + field.id"
                  [class]="inputClass"
                  [attr.placeholder]="field.placeholder"
                  [disabled]="busy()"
                  [attr.aria-invalid]="message ? 'true' : null"
                  [attr.aria-describedby]="message ? 'fill-error-' + field.id : null"
                  (input)="setNumber(field.id, $event)"
                />
              }
              @case ("DROPDOWN") {
                <select
                  [id]="'fill-' + field.id"
                  [class]="selectClass"
                  [disabled]="busy()"
                  [attr.aria-invalid]="message ? 'true' : null"
                  [attr.aria-describedby]="message ? 'fill-error-' + field.id : null"
                  (change)="setText(field.id, $event)"
                >
                  <option value="">Select an option</option>
                  @for (option of field.options ?? []; track option) {
                    <option [value]="option">{{ option }}</option>
                  }
                </select>
              }
              @case ("MULTIPLE_CHOICE") {
                <div role="radiogroup" [attr.aria-labelledby]="'fill-label-' + field.id" class="space-y-2">
                  @for (option of field.options ?? []; track option) {
                    <label class="flex items-center gap-2 text-base">
                      <input type="radio" [name]="'fill-' + field.id" [value]="option" [disabled]="busy()" (change)="setText(field.id, $event)" />
                      {{ option }}
                    </label>
                  }
                </div>
              }
              @case ("CHECKBOXES") {
                <div role="group" [attr.aria-labelledby]="'fill-label-' + field.id" class="space-y-2">
                  @for (option of field.options ?? []; track option) {
                    <label class="flex items-center gap-2 text-base">
                      <input type="checkbox" [value]="option" [disabled]="busy()" (change)="toggle(field.id, option, $event)" />
                      {{ option }}
                    </label>
                  }
                </div>
              }
              @case ("RATING") {
                <div role="radiogroup" [attr.aria-labelledby]="'fill-label-' + field.id" class="flex gap-2">
                  @for (star of stars; track star) {
                    <button
                      type="button"
                      role="radio"
                      class="h-10 w-10 rounded-md border text-base font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-neutral-900"
                      [class.border-neutral-900]="draft(field.id) === star"
                      [class.bg-neutral-900]="draft(field.id) === star"
                      [class.text-white]="draft(field.id) === star"
                      [class.border-neutral-300]="draft(field.id) !== star"
                      [disabled]="busy()"
                      [attr.aria-checked]="draft(field.id) === star"
                      (click)="setRating(field.id, star)"
                    >
                      {{ star }}
                    </button>
                  }
                </div>
              }
            }

            @if (message) {
              <p [id]="'fill-error-' + field.id" role="alert" class="text-sm text-red-600">{{ message }}</p>
            }
          </div>
        }
      }

      @if (formError()) {
        <p role="alert" class="text-sm text-red-600">{{ formError() }}</p>
      }

      <button
        type="submit"
        class="rounded-md bg-neutral-900 px-5 py-2.5 text-base font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-60"
        [disabled]="busy() || preview()"
      >
        {{ busy() ? "Submitting…" : "Submit" }}
      </button>
      @if (preview()) {
        <p class="text-sm text-neutral-500">Preview. Nothing is sent from here.</p>
      }
    </form>
  `,
})
export class FormFillComponent {
  readonly title = input.required<string>();
  readonly description = input<string | null>(null);
  readonly fields = input.required<readonly PublicField[]>();
  readonly preview = input(false);
  readonly busy = input(false);
  /** A message for the whole form from the server, if any. */
  readonly formError = input<string | null>(null);
  /** Messages from the server per field id. */
  readonly serverErrors = input<Readonly<Record<string, string>>>({});

  readonly submitted = output<Record<string, AnswerValue>>();

  protected readonly stars = [1, 2, 3, 4, 5] as const;
  protected readonly inputClass = INPUT_CLASS;
  protected readonly selectClass = `${INPUT_CLASS} bg-white`;
  private readonly drafts = signal<Record<string, DraftValue | undefined>>({});
  private readonly localErrors = signal<Record<string, string>>({});
  /** Fields edited since the current `serverErrors` arrived: their server message is out of date. */
  private readonly dismissed = signal<{ source: Readonly<Record<string, string>>; ids: readonly string[] }>({ source: {}, ids: [] });

  protected draft(id: string): DraftValue | undefined {
    return this.drafts()[id];
  }

  protected messageFor(id: string): string | null {
    const source = this.serverErrors();
    const dismissed = this.dismissed();
    const server = dismissed.source === source && dismissed.ids.includes(id) ? null : (source[id] ?? null);
    return this.localErrors()[id] ?? server;
  }

  protected setText(id: string, event: Event): void {
    this.setDraft(id, readValue(event));
  }

  protected setNumber(id: string, event: Event): void {
    const target = event.target;
    this.setDraft(id, target instanceof HTMLInputElement && target.validity.badInput ? NOT_A_NUMBER : readValue(event));
  }

  protected setRating(id: string, value: number): void {
    this.setDraft(id, value);
  }

  protected toggle(id: string, option: string, event: Event): void {
    const checked = event.target instanceof HTMLInputElement && event.target.checked;
    const current = this.drafts()[id];
    const selected = Array.isArray(current) ? current : [];
    this.setDraft(id, checked ? [...selected.filter((item) => item !== option), option] : selected.filter((item) => item !== option));
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.busy() || this.preview()) {
      return;
    }
    const result = checkAnswers(this.fields(), this.drafts() as Drafts);
    this.localErrors.set(result.errors);
    if (Object.keys(result.errors).length === 0) {
      this.submitted.emit(result.answers);
    }
  }

  private setDraft(id: string, value: DraftValue): void {
    this.drafts.update((drafts) => ({ ...drafts, [id]: value }));
    const source = this.serverErrors();
    this.dismissed.update((current) => ({ source, ids: current.source === source ? [...current.ids, id] : [id] }));
    // An edited field drops its own message; the others stay until the next submit.
    this.localErrors.update((errors) => {
      if (!(id in errors)) {
        return errors;
      }
      return Object.fromEntries(Object.entries(errors).filter(([key]) => key !== id));
    });
  }
}
