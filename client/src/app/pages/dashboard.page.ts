import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { Router } from "@angular/router";
import { AuthService } from "../auth/auth.service";

@Component({
  selector: "app-dashboard-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="border-b border-neutral-200">
      <div class="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
        <span class="text-base font-semibold tracking-tight">Formline</span>
        <div class="flex items-center gap-4 text-sm">
          <span class="text-neutral-600">{{ auth.user()?.email }}</span>
          <button type="button" class="rounded-md border border-neutral-300 px-3 py-1.5 font-medium" (click)="logout()">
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

  async logout(): Promise<void> {
    try {
      await this.auth.logout();
    } catch {
      // The local session is already cleared; leaving is never blocked by a failed request.
    }
    await this.router.navigateByUrl("/login");
  }
}
