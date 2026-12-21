import { inject } from "@angular/core";
import { Router, type CanActivateFn, type UrlTree } from "@angular/router";
import { AuthService } from "./auth.service";

/** Waits for the startup `/me` call, then lets signed-in users in and sends others to `/login`. */
export const authGuard: CanActivateFn = async (): Promise<boolean | UrlTree> => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialize();
  return auth.user() ? true : router.parseUrl("/login");
};

/** Keeps signed-in users off the login and register pages. Signed-out visitors stay where they are. */
export const guestGuard: CanActivateFn = async (): Promise<boolean | UrlTree> => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialize();
  return auth.user() ? router.parseUrl("/dashboard") : true;
};
