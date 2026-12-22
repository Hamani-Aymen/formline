import type { Routes } from "@angular/router";
import { authGuard, guestGuard } from "./auth/auth.guards";
import { BuilderPage } from "./builder/builder.page";
import { leaveBuilderGuard } from "./builder/leave.guard";
import { DashboardPage } from "./dashboard/dashboard.page";
import { LoginPage } from "./pages/login.page";
import { RegisterPage } from "./pages/register.page";
import { PublicFormPage } from "./public-form/public-form.page";
import { ResponsesPageComponent } from "./responses/responses.page";

export const routes: Routes = [
  { path: "login", title: "Sign in - Formline", component: LoginPage, canActivate: [guestGuard] },
  { path: "register", title: "Create account - Formline", component: RegisterPage, canActivate: [guestGuard] },
  { path: "dashboard", title: "Dashboard - Formline", component: DashboardPage, canActivate: [authGuard] },
  { path: "forms/:id/edit", title: "Edit form - Formline", component: BuilderPage, canActivate: [authGuard], canDeactivate: [leaveBuilderGuard] },
  { path: "forms/:id/responses", title: "Responses - Formline", component: ResponsesPageComponent, canActivate: [authGuard] },
  // The public page needs no session: anyone with the link can fill the form.
  { path: "f/:slug", title: "Form - Formline", component: PublicFormPage },
  { path: "", pathMatch: "full", redirectTo: "dashboard" },
  // Unknown paths go to /dashboard; the guard sends signed-out visitors on to /login.
  { path: "**", redirectTo: "dashboard" },
];
