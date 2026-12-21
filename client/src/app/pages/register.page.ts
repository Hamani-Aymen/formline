import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { readApiFailure } from "../auth/api-types";
import { AuthService } from "../auth/auth.service";
import { validateRegister } from "../auth/client-validation";
import { NO_ERRORS, toFormErrors, type FormErrors } from "../auth/error-messages";
import { focusFirstInvalid, formOf, readField } from "../auth/form-dom";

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
            class="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
            [attr.aria-invalid]="errors().name ? 'true' : null"
            [attr.aria-describedby]="errors().name ? 'name-error' : null"
            [value]="name()"
            (input)="name.set(nameEl.value)"
          />
          @if (errors().name; as message) {
            <p id="name-error" role="alert" class="mt-1 text-sm text-red-600">{{ message }}</p>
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
            autocomplete="new-password"
            class="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
            [attr.aria-invalid]="errors().password ? 'true' : null"
            [attr.aria-describedby]="errors().password ? 'password-help password-error' : 'password-help'"
            [value]="password()"
            (input)="password.set(passwordEl.value)"
          />
          <p id="password-help" class="mt-1 text-sm text-neutral-500">At least 15 characters</p>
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
          Create account
        </button>
      </form>
      <p class="mt-6 text-sm text-neutral-600">
        Already have an account?
        <a
          routerLink="/login"
          class="font-medium text-neutral-900 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
          >Sign in</a
        >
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
    const form = formOf(event);
    const name = readField(form, "name", this.name());
    const email = readField(form, "email", this.email());
    const password = readField(form, "password", this.password());
    this.name.set(name);
    this.email.set(email);
    this.password.set(password);

    const invalid = validateRegister(name, email, password);
    if (invalid !== null) {
      this.errors.set(invalid);
      focusFirstInvalid(form, invalid, ["name", "email", "password"]);
      return;
    }

    this.busy.set(true);
    this.errors.set(NO_ERRORS);
    try {
      // The 201 response already carries the user and sets the cookie: no extra /me call.
      await this.auth.register(name, email, password);
      await this.router.navigateByUrl("/dashboard");
    } catch (error) {
      const errors = toFormErrors(readApiFailure(error));
      this.errors.set(errors);
      focusFirstInvalid(form, errors, ["name", "email", "password"]);
    } finally {
      this.busy.set(false);
    }
  }
}
