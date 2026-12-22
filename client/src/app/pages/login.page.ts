import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { readApiFailure } from "../auth/api-types";
import { AuthService } from "../auth/auth.service";
import { validateLogin } from "../auth/client-validation";
import { NO_ERRORS, toFormErrors, type FormErrors } from "../auth/error-messages";
import { focusFirstInvalid, formOf, readField } from "../auth/form-dom";

export const DEMO_EMAIL = "demo@formline.app";
export const DEMO_PASSWORD = "FormlineDemo2026!";

@Component({
  selector: "app-login-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <main class="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6 py-12">
      <h1 class="text-2xl font-semibold tracking-tight">Sign in to Formline</h1>
      <form class="mt-8 space-y-5" (submit)="submit($event)" novalidate>
        <div>
          <label for="email" class="block text-sm font-medium">Email</label>
          <input
            #emailEl
            id="email"
            name="email"
            type="email"
            autocomplete="email"
            class="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
            [attr.aria-invalid]="errors().email ? 'true' : null"
            [attr.aria-describedby]="errors().email ? 'email-error' : null"
            [value]="email()"
            (input)="email.set(emailEl.value)"
          />
          @if (errors().email; as message) {
            <p id="email-error" role="alert" class="mt-1 text-sm text-red-600">{{ message }}</p>
          }
        </div>
        <div>
          <label for="password" class="block text-sm font-medium">Password</label>
          <input
            #passwordEl
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            class="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
            [attr.aria-invalid]="errors().password ? 'true' : null"
            [attr.aria-describedby]="errors().password ? 'password-error' : null"
            [value]="password()"
            (input)="password.set(passwordEl.value)"
          />
          @if (errors().password; as message) {
            <p id="password-error" role="alert" class="mt-1 text-sm text-red-600">{{ message }}</p>
          }
        </div>
        @if (errors().form; as message) {
          <p role="alert" class="text-sm text-red-600">{{ message }}</p>
        }
        <button
          type="submit"
          class="w-full rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-60"
          [disabled]="busy()"
        >
          Sign in
        </button>
        <button
          type="button"
          class="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
          (click)="useDemo()"
        >
          Use Demo Account
        </button>
      </form>
      <p class="mt-6 text-sm text-neutral-600">
        No account?
        <a
          routerLink="/register"
          class="font-medium text-neutral-900 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
          >Create one</a
        >
      </p>
    </main>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly email = signal("");
  readonly password = signal("");
  readonly busy = signal(false);
  readonly errors = signal<FormErrors>(NO_ERRORS);

  /** Fills the demo credentials. It never submits. */
  useDemo(): void {
    this.email.set(DEMO_EMAIL);
    this.password.set(DEMO_PASSWORD);
    this.errors.set(NO_ERRORS);
  }

  async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) {
      return;
    }
    const form = formOf(event);
    const email = readField(form, "email", this.email());
    const password = readField(form, "password", this.password());
    this.email.set(email);
    this.password.set(password);

    const invalid = validateLogin(email, password);
    if (invalid !== null) {
      this.errors.set(invalid);
      focusFirstInvalid(form, invalid, ["email", "password"]);
      return;
    }

    this.busy.set(true);
    this.errors.set(NO_ERRORS);
    try {
      await this.auth.login(email, password);
      await this.router.navigateByUrl("/dashboard");
    } catch (error) {
      const errors = toFormErrors(readApiFailure(error));
      this.errors.set(errors);
      focusFirstInvalid(form, errors, ["email", "password"]);
    } finally {
      this.busy.set(false);
    }
  }
}
