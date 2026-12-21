import { HttpErrorResponse, type HttpInterceptorFn } from "@angular/common/http";
import { inject } from "@angular/core";
import { Router } from "@angular/router";
import { catchError, throwError } from "rxjs";
import { AuthService, SKIP_SIGNED_OUT_REDIRECT } from "./auth.service";

export const CLIENT_HEADER = "X-Formline-Request";
const MUTATING_METHODS: ReadonlySet<string> = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith("/api/")) {
    return next(req);
  }
  const auth = inject(AuthService);
  const router = inject(Router);
  const outgoing = req.clone({
    withCredentials: true,
    ...(MUTATING_METHODS.has(req.method) ? { setHeaders: { [CLIENT_HEADER]: "1" } } : {}),
  });
  // The sign-in this request was sent under. A late 401 from an older sign-in must not clear a newer one.
  const sentUnder = auth.currentGeneration();
  return next(outgoing).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && !req.context.get(SKIP_SIGNED_OUT_REDIRECT)) {
        // Concurrent 401s: only the call that actually signs the user out navigates.
        if (auth.clearUser(sentUnder)) {
          void router.navigateByUrl("/login");
        }
      }
      return throwError(() => error);
    }),
  );
};
