import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { Router } from "@angular/router";
import { AuthService } from "../auth/auth.service";
import { GENERIC_MESSAGE } from "../auth/error-messages";

@Component({
  selector: "app-dashboard-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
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
      <h1 class="text-2xl font-semibold tracking-tight">Dashboard</h1>
    </main>
  `,
})
export class DashboardPage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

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
}
