import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { readApiFailure } from "../auth/api-types";
import { AuthService } from "../auth/auth.service";
import { NO_ERRORS, toFormErrors, type FormErrors } from "../auth/error-messages";

@Component({
  selector: "app-register-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <main class="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6 py-12">
      <h1 class="text-2xl font-semibold tracking-tight">Create your Formline account</h1>
      <form class="mt-8 space-y-5" (submit)="submit($event)" novalidate>
        <div>
          <label for="name" class="block text-sm font-medium">Name</label>
          <input
            #nameEl
            id="name"
            name="name"
            type="text"
            autocomplete="name"
            class="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
            [value]="name()"
            (input)="name.set(nameEl.value)"
          />
          @if (errors().name; as message) {
            <p role="alert" class="mt-1 text-sm text-red-600">{{ message }}</p>
          }
        </div>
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
          @if (errors().email; as message) {
            <p role="alert" class="mt-1 text-sm text-red-600">{{ message }}</p>
          }
        </div>
        <div>
          <label for="password" class="block text-sm font-medium">Password</label>
          <input
            #passwordEl
            id="password"
            name="password"
            type="password"
            autocomplete="new-password"
            aria-describedby="password-help"
            class="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
            [value]="password()"
            (input)="password.set(passwordEl.value)"
          />
          <p id="password-help" class="mt-1 text-sm text-neutral-500">At least 15 characters</p>
          @if (errors().password; as message) {
            <p role="alert" class="mt-1 text-sm text-red-600">{{ message }}</p>
          }
        </div>
        @if (errors().form; as message) {
          <p role="alert" class="text-sm text-red-600">{{ message }}</p>
        }
        <button
          type="submit"
          class="w-full rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
          [disabled]="busy()"
        >
          Create account
        </button>
      </form>
      <p class="mt-6 text-sm text-neutral-600">
        Already have an account?
        <a routerLink="/login" class="font-medium text-neutral-900 underline">Sign in</a>
      </p>
    </main>
  `,
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly name = signal("");
  readonly email = signal("");
  readonly password = signal("");
  readonly busy = signal(false);
  readonly errors = signal<FormErrors>(NO_ERRORS);

  async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.errors.set(NO_ERRORS);
    try {
      // The 201 response already carries the user and sets the cookie: no extra /me call.
      await this.auth.register(this.name(), this.email(), this.password());
      await this.router.navigateByUrl("/dashboard");
    } catch (error) {
      this.errors.set(toFormErrors(readApiFailure(error)));
    } finally {
      this.busy.set(false);
    }
  }
}
