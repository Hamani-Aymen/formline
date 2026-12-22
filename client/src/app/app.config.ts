import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { type ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from "@angular/core";
import { RouteReuseStrategy, provideRouter } from "@angular/router";
import { routes } from "./app.routes";
import { ParamAwareReuseStrategy } from "./param-aware-reuse";
import { authInterceptor } from "./auth/auth.interceptor";
import { AuthService } from "./auth/auth.service";

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    { provide: RouteReuseStrategy, useClass: ParamAwareReuseStrategy },
    provideHttpClient(withInterceptors([authInterceptor])),
    // One /me call at startup decides signed-in or signed-out before the first navigation.
    provideAppInitializer(() => inject(AuthService).initialize()),
  ],
};
