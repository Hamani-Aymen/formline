import { HttpClient, provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { ApplicationInitStatus, inject, provideAppInitializer } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { Router, provideRouter, type UrlTree } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authGuard, guestGuard } from "./auth.guards";
import { authInterceptor } from "./auth.interceptor";
import { AuthService, STARTUP_TIMEOUT_MS } from "./auth.service";

const USER = { id: "u1", email: "a@example.com", name: "A" };

function setup(): { http: HttpClient; ctrl: HttpTestingController; auth: AuthService; router: Router } {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  return {
    http: TestBed.inject(HttpClient),
    ctrl: TestBed.inject(HttpTestingController),
    auth: TestBed.inject(AuthService),
    router: TestBed.inject(Router),
  };
}

afterEach(() => {
  TestBed.inject(HttpTestingController).verify();
});

describe("AuthService startup", () => {
  it("sets the user when /me answers 200", async () => {
    const { auth, ctrl } = setup();
    const done = auth.initialize();
    ctrl.expectOne("/api/auth/me").flush({ user: USER });
    await done;
    expect(auth.user()).toEqual(USER);
    expect(auth.initFailed()).toBe(false);
  });

  it("sets null without redirecting or failing when /me answers 401", async () => {
    const { auth, ctrl, router } = setup();
    const navigate = vi.spyOn(router, "navigateByUrl");
    const done = auth.initialize();
    ctrl.expectOne("/api/auth/me").flush({ error: { code: "UNAUTHENTICATED" } }, { status: 401, statusText: "Unauthorized" });
    await done;
    expect(auth.user()).toBeNull();
    expect(auth.initFailed()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("records an explicit failure state on a server error", async () => {
    const { auth, ctrl } = setup();
    const done = auth.initialize();
    ctrl.expectOne("/api/auth/me").flush({}, { status: 500, statusText: "Server Error" });
    await done;
    expect(auth.user()).toBeNull();
    expect(auth.initFailed()).toBe(true);
  });

  it("asks the server only once", async () => {
    const { auth, ctrl } = setup();
    const first = auth.initialize();
    const second = auth.initialize();
    ctrl.expectOne("/api/auth/me").flush({ user: USER });
    await Promise.all([first, second]);
    expect(auth.user()).toEqual(USER);
  });

  it("gives up after the startup timeout and records the failure", async () => {
    vi.useFakeTimers();
    try {
      const { auth, ctrl } = setup();
      const done = auth.initialize();
      const request = ctrl.expectOne("/api/auth/me");
      await vi.advanceTimersByTimeAsync(STARTUP_TIMEOUT_MS);
      await done;
      expect(request.cancelled).toBe(true);
      expect(auth.user()).toBeNull();
      expect(auth.initFailed()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets Angular finish bootstrapping when the startup call never answers", async () => {
    vi.useFakeTimers();
    try {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          provideHttpClient(withInterceptors([authInterceptor])),
          provideHttpClientTesting(),
          provideAppInitializer(() => inject(AuthService).initialize()),
        ],
      });
      const ctrl = TestBed.inject(HttpTestingController);
      const status = TestBed.inject(ApplicationInitStatus);
      ctrl.expectOne("/api/auth/me");
      expect(status.done).toBe(false);
      await vi.advanceTimersByTimeAsync(STARTUP_TIMEOUT_MS);
      await status.donePromise;
      expect(status.done).toBe(true);
      expect(TestBed.inject(AuthService).initFailed()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the failure state after a later successful login", async () => {
    const { auth, ctrl } = setup();
    const done = auth.initialize();
    ctrl.expectOne("/api/auth/me").flush({}, { status: 500, statusText: "Server Error" });
    await done;
    expect(auth.initFailed()).toBe(true);

    const attempt = auth.login("a@example.com", "some password value");
    ctrl.expectOne("/api/auth/login").flush({ user: USER });
    await attempt;
    expect(auth.initFailed()).toBe(false);
    expect(auth.user()).toEqual(USER);
  });
});

describe("AuthService logout", () => {
  it("clears the user only after the server answered", async () => {
    const { auth, ctrl } = setup();
    auth.user.set(USER);
    const attempt = auth.logout();
    const request = ctrl.expectOne("/api/auth/logout");
    expect(request.request.headers.get("X-Formline-Request")).toBe("1");
    expect(auth.user()).toEqual(USER);
    request.flush(null, { status: 204, statusText: "No Content" });
    await attempt;
    expect(auth.user()).toBeNull();
  });

  it("keeps the user signed in and rejects when the server answers 500", async () => {
    const { auth, ctrl } = setup();
    auth.user.set(USER);
    const attempt = auth.logout();
    ctrl.expectOne("/api/auth/logout").flush({}, { status: 500, statusText: "Server Error" });
    await expect(attempt).rejects.toBeDefined();
    expect(auth.user()).toEqual(USER);
  });

  it("keeps the user signed in and rejects on a network error", async () => {
    const { auth, ctrl } = setup();
    auth.user.set(USER);
    const attempt = auth.logout();
    ctrl.expectOne("/api/auth/logout").error(new ProgressEvent("error"));
    await expect(attempt).rejects.toBeDefined();
    expect(auth.user()).toEqual(USER);
  });
});

describe("authInterceptor", () => {
  let fixture: ReturnType<typeof setup>;

  beforeEach(() => {
    fixture = setup();
  });

  it("sends the client header on mutating methods only, and credentials on all API calls", () => {
    const { http, ctrl } = fixture;
    http.get("/api/forms").subscribe();
    const get = ctrl.expectOne("/api/forms");
    expect(get.request.headers.has("X-Formline-Request")).toBe(false);
    expect(get.request.withCredentials).toBe(true);
    get.flush({});

    http.post("/api/forms", {}).subscribe();
    const post = ctrl.expectOne("/api/forms");
    expect(post.request.headers.get("X-Formline-Request")).toBe("1");
    expect(post.request.withCredentials).toBe(true);
    post.flush({});
  });

  it("clears state and goes to /login on a 401 from a protected request", () => {
    const { http, ctrl, auth, router } = fixture;
    auth.user.set(USER);
    const navigate = vi.spyOn(router, "navigateByUrl").mockResolvedValue(true);
    http.get("/api/forms").subscribe({ error: () => undefined });
    ctrl.expectOne("/api/forms").flush({}, { status: 401, statusText: "Unauthorized" });
    expect(auth.user()).toBeNull();
    expect(navigate).toHaveBeenCalledWith("/login");
  });

  it.each([403, 429, 500])("keeps the user signed in and does not redirect on a %i", (status) => {
    const { http, ctrl, auth, router } = fixture;
    auth.user.set(USER);
    const navigate = vi.spyOn(router, "navigateByUrl").mockResolvedValue(true);
    http.get("/api/forms").subscribe({ error: () => undefined });
    ctrl.expectOne("/api/forms").flush({}, { status, statusText: "Error" });
    expect(auth.user()).toEqual(USER);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("navigates to /login once when several requests answer 401 together", () => {
    const { http, ctrl, auth, router } = fixture;
    auth.user.set(USER);
    const navigate = vi.spyOn(router, "navigateByUrl").mockResolvedValue(true);
    http.get("/api/forms").subscribe({ error: () => undefined });
    http.get("/api/forms/1").subscribe({ error: () => undefined });
    ctrl.expectOne("/api/forms").flush({}, { status: 401, statusText: "Unauthorized" });
    ctrl.expectOne("/api/forms/1").flush({}, { status: 401, statusText: "Unauthorized" });
    expect(auth.user()).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it("ignores a late 401 from an older sign-in after the user signed in again", async () => {
    const { http, ctrl, auth, router } = fixture;
    auth.user.set(USER);
    const navigate = vi.spyOn(router, "navigateByUrl").mockResolvedValue(true);
    http.get("/api/forms").subscribe({ error: () => undefined });
    http.get("/api/forms/1").subscribe({ error: () => undefined });
    ctrl.expectOne("/api/forms").flush({}, { status: 401, statusText: "Unauthorized" });
    expect(auth.user()).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);

    const again = auth.login("a@example.com", "some password value");
    ctrl.expectOne("/api/auth/login").flush({ user: USER });
    await again;

    ctrl.expectOne("/api/forms/1").flush({}, { status: 401, statusText: "Unauthorized" });
    expect(auth.user()).toEqual(USER);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it("does not redirect when a login attempt answers 401", async () => {
    const { ctrl, auth, router } = fixture;
    const navigate = vi.spyOn(router, "navigateByUrl");
    const attempt = auth.login("a@example.com", "wrong").catch(() => undefined);
    ctrl.expectOne("/api/auth/login").flush({ error: { code: "INVALID_CREDENTIALS" } }, { status: 401, statusText: "Unauthorized" });
    await attempt;
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("route guards", () => {
  async function run(guard: typeof authGuard, signedIn: boolean): Promise<boolean | UrlTree> {
    const { ctrl } = setup();
    const result = TestBed.runInInjectionContext(() => guard({} as never, {} as never)) as Promise<boolean | UrlTree>;
    const request = ctrl.expectOne("/api/auth/me");
    if (signedIn) {
      request.flush({ user: USER });
    } else {
      request.flush({}, { status: 401, statusText: "Unauthorized" });
    }
    return result;
  }

  it("authGuard waits for startup and redirects a signed-out visitor to /login", async () => {
    const result = await run(authGuard, false);
    expect(String(result)).toBe("/login");
  });

  it("authGuard lets a signed-in user through", async () => {
    expect(await run(authGuard, true)).toBe(true);
  });

  it("guestGuard keeps a signed-out visitor on the login and register pages", async () => {
    expect(await run(guestGuard, false)).toBe(true);
  });

  it("guestGuard sends a signed-in user to /dashboard", async () => {
    expect(String(await run(guestGuard, true))).toBe("/dashboard");
  });
});
