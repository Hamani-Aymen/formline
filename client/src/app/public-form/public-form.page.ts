import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { readApiFailure } from "../auth/api-types";
import { GENERIC_MESSAGE } from "../auth/error-messages";
import type { AnswerValue } from "./answer-checks";
import { FormFillComponent } from "./form-fill.component";
import { PublicFormsApi, type PublicForm } from "./public-forms-api";
import { describeSubmitFailure } from "./submit-errors";

type View =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "error"; message: string }
  | { kind: "form"; form: PublicForm }
  | { kind: "thanks"; message: string };

@Component({
  selector: "app-public-form-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormFillComponent, RouterLink],
  template: `
    <main class="mx-auto flex min-h-screen max-w-2xl flex-col px-6 py-12">
      <div class="flex-1">
        @switch (view().kind) {
          @case ("loading") {
            <p class="text-neutral-500" role="status">Loading…</p>
          }
          @case ("unavailable") {
            <h1 class="text-2xl font-semibold tracking-tight">This form is not available.</h1>
          }
          @case ("error") {
            <p role="alert" class="text-red-600">{{ errorMessage() }}</p>
          }
          @case ("form") {
            @if (formView(); as form) {
              <app-form-fill
                [title]="form.title"
                [description]="form.description"
                [fields]="form.fields"
                [busy]="busy()"
                [formError]="submitError()"
                [serverErrors]="fieldErrors()"
                (submitted)="submit($event)"
              />
            }
          }
          @case ("thanks") {
            <div class="space-y-3" role="status">
              <h1 class="text-2xl font-semibold tracking-tight">Thank you</h1>
              <p class="whitespace-pre-line text-neutral-700">{{ thanksMessage() }}</p>
            </div>
          }
        }
      </div>
      <footer class="pt-12 text-sm text-neutral-500">
        <a routerLink="/" class="hover:text-neutral-900">Built with Formline</a>
      </footer>
    </main>
  `,
})
export class PublicFormPage {
  private readonly api = inject(PublicFormsApi);
  private readonly slug: string = inject(ActivatedRoute).snapshot.paramMap.get("slug") ?? "";

  protected readonly view = signal<View>({ kind: "loading" });
  protected readonly busy = signal(false);
  protected readonly submitError = signal<string | null>(null);
  protected readonly fieldErrors = signal<Record<string, string>>({});

  constructor() {
    void this.load();
  }

  protected formView(): PublicForm | null {
    const view = this.view();
    return view.kind === "form" ? view.form : null;
  }

  protected errorMessage(): string {
    const view = this.view();
    return view.kind === "error" ? view.message : "";
  }

  protected thanksMessage(): string {
    const view = this.view();
    return view.kind === "thanks" ? view.message : "";
  }

  private async load(): Promise<void> {
    try {
      this.view.set({ kind: "form", form: await this.api.get(this.slug) });
    } catch (error) {
      const failure = readApiFailure(error);
      if (failure.code === "NOT_FOUND") {
        this.view.set({ kind: "unavailable" });
      } else if (failure.code === "NETWORK") {
        this.view.set({ kind: "error", message: "Cannot reach the server. Check your connection and try again." });
      } else if (failure.code === "RATE_LIMITED") {
        this.view.set({ kind: "error", message: "Too many requests. Try again in a minute." });
      } else {
        this.view.set({ kind: "error", message: GENERIC_MESSAGE });
      }
    }
  }

  protected async submit(answers: Record<string, AnswerValue>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.submitError.set(null);
    this.fieldErrors.set({});
    try {
      const message = await this.api.submit(this.slug, answers);
      this.view.set({ kind: "thanks", message });
    } catch (error) {
      const problem = describeSubmitFailure(readApiFailure(error), new Set(this.formView()?.fields.map((field) => field.id) ?? []));
      if (problem.unavailable) {
        this.view.set({ kind: "unavailable" });
      } else {
        this.submitError.set(problem.form);
        this.fieldErrors.set(problem.fields);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
