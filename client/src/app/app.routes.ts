import type { Routes } from "@angular/router";
import { authGuard, guestGuard } from "./auth/auth.guards";
import { DashboardPage } from "./pages/dashboard.page";
import { LoginPage } from "./pages/login.page";
import { RegisterPage } from "./pages/register.page";

export const routes: Routes = [
  { path: "login", title: "Sign in - Formline", component: LoginPage, canActivate: [guestGuard] },
  { path: "register", title: "Create account - Formline", component: RegisterPage, canActivate: [guestGuard] },
  { path: "dashboard", title: "Dashboard - Formline", component: DashboardPage, canActivate: [authGuard] },
  { path: "", pathMatch: "full", redirectTo: "dashboard" },
  // Unknown paths go to /dashboard; the guard sends signed-out visitors on to /login.
  { path: "**", redirectTo: "dashboard" },
];
