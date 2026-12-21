import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { readApiFailure } from "../auth/api-types";
import { AuthService } from "../auth/auth.service";
import { NO_ERRORS, toFormErrors, type FormErrors } from "../auth/error-messages";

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
            class="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
            [value]="email()"
            (input)="email.set(emailEl.value)"
          />
        </div>
        <div>
          <label for="password" class="block text-sm font-medium">Password</label>
          <input
            #passwordEl
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            class="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
            [value]="password()"
            (input)="password.set(passwordEl.value)"
          />
        </div>
        @if (errors().form; as message) {
          <p role="alert" class="text-sm text-red-600">{{ message }}</p>
        }
        <button
          type="submit"
          class="w-full rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
          [disabled]="busy()"
        >
          Sign in
        </button>
        <button
          type="button"
          class="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium"
          (click)="useDemo()"
        >
          Use Demo Account
        </button>
      </form>
      <p class="mt-6 text-sm text-neutral-600">
        No account?
        <a routerLink="/register" class="font-medium text-neutral-900 underline">Create one</a>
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
    this.busy.set(true);
    this.errors.set(NO_ERRORS);
    try {
      await this.auth.login(this.email(), this.password());
      await this.router.navigateByUrl("/dashboard");
    } catch (error) {
      this.errors.set(toFormErrors(readApiFailure(error)));
    } finally {
      this.busy.set(false);
    }
  }
}
