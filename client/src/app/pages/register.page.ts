import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { readApiFailure } from "../auth/api-types";
import { AuthService } from "../auth/auth.service";
import { validateRegister } from "../auth/client-validation";
import {
  MESSAGES,
  NO_ERRORS,
  toFormErrors,
  type FormErrors,
} from "../auth/error-messages";
import {
  focusField,
  focusFirstInvalid,
  formOf,
  readField,
} from "../auth/form-dom";

const FIELD_ORDER = ["name", "email", "password"] as const;

@Component({
  selector: "app-register-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <main
      class="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6 py-12"
    >
      <h1 class="text-2xl font-semibold tracking-tight">
        Create your Formline account
      </h1>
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
            <p id="name-error" role="alert" class="mt-1 text-sm text-red-600">
              {{ message }}
            </p>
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
            <p id="email-error" role="alert" class="mt-1 text-sm text-red-600">
              {{ message }}
            </p>
          }
        </div>
        <div>
          <label for="password" class="block text-sm font-medium"
            >Password</label
          >
          <div class="relative mt-1">
            <input
              #passwordEl
              id="password"
              name="password"
              [type]="showPasswords() ? 'text' : 'password'"
              autocomplete="new-password"
              spellcheck="false"
              autocapitalize="none"
              class="block w-full rounded-md border border-neutral-300 py-2 pl-3 pr-11 text-sm focus:border-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 [&::-ms-reveal]:hidden"
              [attr.aria-invalid]="errors().password ? 'true' : null"
              [attr.aria-describedby]="
                errors().password
                  ? 'password-help password-error'
                  : 'password-help'
              "
              [value]="password()"
              (input)="password.set(passwordEl.value)"
            />
            <button
              type="button"
              class="absolute inset-y-0 right-0 flex items-center rounded-md px-3 text-neutral-500 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
              aria-controls="password confirm-password"
              [attr.aria-label]="
                showPasswords() ? 'Hide password' : 'Show password'
              "
              (click)="showPasswords.set(!showPasswords())"
            >
              @if (showPasswords()) {
                <svg
                  class="h-5 w-5"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke-width="1.5"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.242 4.242L9.88 9.88"
                  />
                </svg>
              } @else {
                <svg
                  class="h-5 w-5"
                  xmlns="http://www.w3.org/2000/svg"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke-width="1.5"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z"
                  />
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
                  />
                </svg>
              }
            </button>
          </div>
          <p id="password-help" class="mt-1 text-sm text-neutral-500">
            At least 15 characters
          </p>
          @if (errors().password; as message) {
            <p
              id="password-error"
              role="alert"
              class="mt-1 text-sm text-red-600"
            >
              {{ message }}
            </p>
          }
        </div>
        <div>
          <label for="confirm-password" class="block text-sm font-medium"
            >Confirm password</label
          >
          <input
            #confirmEl
            id="confirm-password"
            name="confirmPassword"
            [type]="showPasswords() ? 'text' : 'password'"
            autocomplete="new-password"
            spellcheck="false"
            autocapitalize="none"
            class="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 [&::-ms-reveal]:hidden"
            [attr.aria-invalid]="confirmError() ? 'true' : null"
            [attr.aria-describedby]="
              confirmError() ? 'confirm-password-error' : null
            "
            [value]="confirmPassword()"
            (input)="confirmPassword.set(confirmEl.value)"
          />
          @if (confirmError(); as message) {
            <p
              id="confirm-password-error"
              role="alert"
              class="mt-1 text-sm text-red-600"
            >
              {{ message }}
            </p>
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
  readonly confirmPassword = signal("");
  readonly showPasswords = signal(false);
  readonly busy = signal(false);
  readonly errors = signal<FormErrors>(NO_ERRORS);
  private readonly submitted = signal(false);

  // The confirm value is checked here only and never sent. Once a submit has been attempted the
  // message follows both fields, so it clears as soon as they match and returns if they diverge.
  readonly confirmError = computed(() =>
    this.submitted() && this.password() !== this.confirmPassword()
      ? MESSAGES.passwordMismatch
      : null,
  );

  async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) {
      return;
    }
    const form = formOf(event);
    const name = readField(form, "name", this.name());
    const email = readField(form, "email", this.email());
    const password = readField(form, "password", this.password());
    const confirmPassword = readField(
      form,
      "confirmPassword",
      this.confirmPassword(),
    );
    this.name.set(name);
    this.email.set(email);
    this.password.set(password);
    this.confirmPassword.set(confirmPassword);
    this.submitted.set(true);

    // A mismatch stops the request here, so it never spends the register rate-limit budget.
    const invalid = validateRegister(name, email, password);
    const mismatch = password !== confirmPassword;
    if (invalid !== null || mismatch) {
      this.errors.set(invalid ?? NO_ERRORS);
      if (invalid !== null) {
        focusFirstInvalid(form, invalid, FIELD_ORDER);
      } else {
        focusField(form, "confirmPassword");
      }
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
      focusFirstInvalid(form, errors, FIELD_ORDER);
    } finally {
      this.busy.set(false);
    }
  }
}
