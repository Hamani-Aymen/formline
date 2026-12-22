import { provideHttpClient, withInterceptors } from "@angular/common/http";
import {
  HttpTestingController,
  provideHttpClientTesting,
} from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routes } from "../app.routes";
import { authInterceptor } from "../auth/auth.interceptor";
import { AuthService } from "../auth/auth.service";
import { DashboardPage } from "../dashboard/dashboard.page";
import { DEMO_EMAIL, DEMO_PASSWORD, LoginPage } from "./login.page";
import { RegisterPage } from "./register.page";

const USER = { id: "u1", email: "a@example.com", name: "A" };
const VALID_PASSWORD = "a long enough password";

function configure(): HttpTestingController {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  return TestBed.inject(HttpTestingController);
}

function field(root: HTMLElement, id: string): HTMLInputElement {
  const element = root.querySelector<HTMLInputElement>(`#${id}`);
  if (element === null) {
    throw new Error(`missing #${id}`);
  }
  return element;
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input"));
}

function submitForm(root: HTMLElement): void {
  const form = root.querySelector("form");
  if (form === null) {
    throw new Error("missing form");
  }
  form.dispatchEvent(new Event("submit", { cancelable: true }));
}

afterEach(() => {
  TestBed.inject(HttpTestingController).verify();
});

describe("routes", () => {
  it.each(["login", "register", "dashboard", "forms/:id/edit", "forms/:id/responses", "f/:slug"])(
    "gives /%s a page title",
    (path) => {
      configure();
      expect(routes.find((route) => route.path === path)?.title).toBeTruthy();
    },
  );
});

describe("LoginPage", () => {
  it("Use Demo Account fills both fields and sends nothing", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(LoginPage);
    const root = fixture.nativeElement as HTMLElement;
    const navigate = vi.spyOn(TestBed.inject(Router), "navigateByUrl");
    fixture.detectChanges();

    const demo = Array.from(root.querySelectorAll("button")).find((b) =>
      b.textContent.includes("Use Demo Account"),
    );
    demo?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(field(root, "email").value).toBe(DEMO_EMAIL);
    expect(field(root, "password").value).toBe(DEMO_PASSWORD);
    ctrl.expectNone(() => true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("shows the generic message on 401 and stays on the page", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(LoginPage);
    const root = fixture.nativeElement as HTMLElement;
    const navigate = vi.spyOn(TestBed.inject(Router), "navigateByUrl");
    fixture.detectChanges();

    type(field(root, "email"), "a@example.com");
    type(field(root, "password"), "wrong password value");
    const submit = fixture.componentInstance.submit(new Event("submit"));
    ctrl
      .expectOne("/api/auth/login")
      .flush(
        { error: { code: "INVALID_CREDENTIALS" } },
        { status: 401, statusText: "Unauthorized" },
      );
    await submit;
    fixture.detectChanges();

    expect(root.textContent).toContain("The email or password is incorrect.");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("hands the returned user to AuthService and goes to /dashboard on success", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(LoginPage);
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigateByUrl")
      .mockResolvedValue(true);
    fixture.componentInstance.email.set("a@example.com");
    fixture.componentInstance.password.set("some password value");

    const submit = fixture.componentInstance.submit(new Event("submit"));
    ctrl.expectOne("/api/auth/login").flush({ user: USER });
    await submit;

    expect(TestBed.inject(AuthService).user()?.id).toBe("u1");
    expect(navigate).toHaveBeenCalledWith("/dashboard");
  });

  it("shows field errors and sends nothing when the form is blank", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(LoginPage);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    await fixture.componentInstance.submit(new Event("submit"));
    fixture.detectChanges();

    ctrl.expectNone(() => true);
    expect(root.textContent).toContain("Enter a valid email address.");
    expect(root.textContent).toContain("Enter your password.");
    expect(field(root, "email").getAttribute("aria-invalid")).toBe("true");
    expect(field(root, "email").getAttribute("aria-describedby")).toBe(
      "email-error",
    );
    expect(field(root, "password").getAttribute("aria-invalid")).toBe("true");
  });

  it("does not send a malformed email and moves focus to the first invalid field", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(LoginPage);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    type(field(root, "email"), "not-an-email");
    type(field(root, "password"), "x");
    submitForm(root);
    await fixture.whenStable();
    fixture.detectChanges();

    ctrl.expectNone(() => true);
    expect(root.textContent).toContain("Enter a valid email address.");
    expect(document.activeElement).toBe(field(root, "email"));
  });

  it("sends the current DOM values even when no input event fired (autofill)", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(LoginPage);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    field(root, "email").value = "filled@example.com";
    field(root, "password").value = "autofilled password";
    submitForm(root);

    const request = ctrl.expectOne("/api/auth/login");
    expect(request.request.body).toEqual({
      email: "filled@example.com",
      password: "autofilled password",
    });
    request.flush(
      { error: { code: "INVALID_CREDENTIALS" } },
      { status: 401, statusText: "Unauthorized" },
    );
    await fixture.whenStable();
  });
});

describe("RegisterPage", () => {
  function fill(page: RegisterPage, password = VALID_PASSWORD): void {
    page.name.set("B");
    page.email.set("b@example.com");
    page.password.set(password);
    page.confirmPassword.set(password);
  }

  function toggleButton(root: HTMLElement): HTMLButtonElement {
    const button = Array.from(root.querySelectorAll("button")).find((b) =>
      /^(Show|Hide) password$/.test(b.getAttribute("aria-label") ?? ""),
    );
    if (button === undefined) {
      throw new Error("missing show/hide button");
    }
    return button;
  }

  it("shows the password helper text", () => {
    configure();
    const fixture = TestBed.createComponent(RegisterPage);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      "At least 15 characters",
    );
  });

  it("shows name, email and password errors and sends nothing when the form is blank", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(RegisterPage);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    await fixture.componentInstance.submit(new Event("submit"));
    fixture.detectChanges();

    ctrl.expectNone(() => true);
    expect(root.textContent).toContain(
      "Enter your name (up to 100 characters).",
    );
    expect(root.textContent).toContain("Enter a valid email address.");
    expect(root.textContent).toContain("Enter your password.");
    expect(field(root, "password").getAttribute("aria-describedby")).toBe(
      "password-help password-error",
    );
  });

  it("does not send a password shorter than 15 characters", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(RegisterPage);
    const root = fixture.nativeElement as HTMLElement;
    fill(fixture.componentInstance, "short");
    fixture.detectChanges();

    await fixture.componentInstance.submit(new Event("submit"));
    fixture.detectChanges();

    ctrl.expectNone(() => true);
    expect(root.textContent).toContain("Use at least 15 characters.");
  });

  it("maps server field issues, including the name, and does not navigate on failure", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(RegisterPage);
    const navigate = vi.spyOn(TestBed.inject(Router), "navigateByUrl");
    fill(fixture.componentInstance);
    fixture.detectChanges();

    const submit = fixture.componentInstance.submit(new Event("submit"));
    ctrl.expectOne("/api/auth/register").flush(
      {
        error: {
          code: "VALIDATION_FAILED",
          details: {
            fields: [
              { path: "name", code: "TOO_BIG" },
              { path: "password", code: "PASSWORD_COMMON" },
            ],
          },
        },
      },
      { status: 400, statusText: "Bad Request" },
    );
    await submit;
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain("Enter your name (up to 100 characters).");
    expect(text).toContain("This password is too common. Choose another.");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("goes to /dashboard after a 201 without calling /me", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(RegisterPage);
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigateByUrl")
      .mockResolvedValue(true);
    fill(fixture.componentInstance);

    const submit = fixture.componentInstance.submit(new Event("submit"));
    ctrl
      .expectOne("/api/auth/register")
      .flush(
        { user: { id: "u2", email: "b@example.com", name: "B" } },
        { status: 201, statusText: "Created" },
      );
    await submit;

    expect(TestBed.inject(AuthService).user()?.email).toBe("b@example.com");
    expect(navigate).toHaveBeenCalledWith("/dashboard");
    ctrl.expectNone("/api/auth/me");
  });

  it("sends the current DOM values even when no input event fired (autofill)", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(RegisterPage);
    const root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    field(root, "name").value = "Filled";
    field(root, "email").value = "filled@example.com";
    field(root, "password").value = "an autofilled password";
    field(root, "confirm-password").value = "an autofilled password";
    submitForm(root);

    const request = ctrl.expectOne("/api/auth/register");
    expect(request.request.body).toEqual({
      name: "Filled",
      email: "filled@example.com",
      password: "an autofilled password",
    });
    request.flush(
      { error: { code: "EMAIL_ALREADY_REGISTERED" } },
      { status: 409, statusText: "Conflict" },
    );
    await fixture.whenStable();
  });

  describe("confirm password and show/hide (D23)", () => {
    it("shows no mismatch message before the first submit", () => {
      configure();
      const fixture = TestBed.createComponent(RegisterPage);
      const root = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();

      type(field(root, "password"), "one password value");
      type(field(root, "confirm-password"), "another value");
      fixture.detectChanges();

      expect(root.textContent).not.toContain("Passwords do not match.");
    });

    it("sends no request on a mismatch, shows the message and focuses the confirm field", async () => {
      const ctrl = configure();
      const fixture = TestBed.createComponent(RegisterPage);
      const root = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();

      type(field(root, "name"), "B");
      type(field(root, "email"), "b@example.com");
      type(field(root, "password"), VALID_PASSWORD);
      type(field(root, "confirm-password"), `${VALID_PASSWORD}x`);
      submitForm(root);
      await fixture.whenStable();
      fixture.detectChanges();

      ctrl.expectNone(() => true);
      expect(root.textContent).toContain("Passwords do not match.");
      const confirm = field(root, "confirm-password");
      expect(confirm.getAttribute("aria-invalid")).toBe("true");
      expect(confirm.getAttribute("aria-describedby")).toBe(
        "confirm-password-error",
      );
      expect(document.activeElement).toBe(confirm);
    });

    it("re-checks when either field changes after a failed submit", async () => {
      const ctrl = configure();
      const fixture = TestBed.createComponent(RegisterPage);
      const root = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();

      type(field(root, "name"), "B");
      type(field(root, "email"), "b@example.com");
      type(field(root, "password"), VALID_PASSWORD);
      type(field(root, "confirm-password"), "different");
      submitForm(root);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(root.textContent).toContain("Passwords do not match.");

      type(field(root, "confirm-password"), VALID_PASSWORD);
      fixture.detectChanges();
      expect(root.textContent).not.toContain("Passwords do not match.");

      // Editing the first password after the confirm field matched brings the message back.
      type(field(root, "password"), `${VALID_PASSWORD}!`);
      fixture.detectChanges();
      expect(root.textContent).toContain("Passwords do not match.");

      type(field(root, "confirm-password"), `${VALID_PASSWORD}!`);
      fixture.detectChanges();
      expect(root.textContent).not.toContain("Passwords do not match.");
      ctrl.expectNone(() => true);
    });

    it("sends exactly name, email and password when the values match", async () => {
      const ctrl = configure();
      const fixture = TestBed.createComponent(RegisterPage);
      const navigate = vi
        .spyOn(TestBed.inject(Router), "navigateByUrl")
        .mockResolvedValue(true);
      fill(fixture.componentInstance);

      const submit = fixture.componentInstance.submit(new Event("submit"));
      const request = ctrl.expectOne("/api/auth/register");
      expect(request.request.body).toEqual({
        name: "B",
        email: "b@example.com",
        password: VALID_PASSWORD,
      });
      expect(Object.keys(request.request.body as object).sort()).toEqual([
        "email",
        "name",
        "password",
      ]);
      request.flush(
        { user: { id: "u2", email: "b@example.com", name: "B" } },
        { status: 201, statusText: "Created" },
      );
      await submit;
      expect(navigate).toHaveBeenCalledWith("/dashboard");
    });

    it("still reports the other field errors when the passwords also differ", async () => {
      const ctrl = configure();
      const fixture = TestBed.createComponent(RegisterPage);
      const root = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();

      type(field(root, "password"), "short");
      type(field(root, "confirm-password"), "other");
      submitForm(root);
      await fixture.whenStable();
      fixture.detectChanges();

      ctrl.expectNone(() => true);
      expect(root.textContent).toContain(
        "Enter your name (up to 100 characters).",
      );
      expect(root.textContent).toContain("Use at least 15 characters.");
      expect(root.textContent).toContain("Passwords do not match.");
    });

    it("has one toggle that shows and hides both fields without submitting", () => {
      const ctrl = configure();
      const fixture = TestBed.createComponent(RegisterPage);
      const root = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();

      const button = toggleButton(root);
      expect(button.type).toBe("button");
      expect(button.getAttribute("aria-label")).toBe("Show password");
      expect(button.querySelector("svg")).not.toBeNull();
      expect(field(root, "password").type).toBe("password");
      expect(field(root, "confirm-password").type).toBe("password");

      button.click();
      fixture.detectChanges();
      expect(toggleButton(root).getAttribute("aria-label")).toBe(
        "Hide password",
      );
      expect(field(root, "password").type).toBe("text");
      expect(field(root, "confirm-password").type).toBe("text");

      toggleButton(root).click();
      fixture.detectChanges();
      expect(toggleButton(root).getAttribute("aria-label")).toBe(
        "Show password",
      );
      expect(field(root, "password").type).toBe("password");
      expect(field(root, "confirm-password").type).toBe("password");
      ctrl.expectNone(() => true);
    });

    it("marks both password fields as new-password so password managers can fill them", () => {
      configure();
      const fixture = TestBed.createComponent(RegisterPage);
      const root = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();

      expect(field(root, "password").getAttribute("autocomplete")).toBe(
        "new-password",
      );
      expect(field(root, "confirm-password").getAttribute("autocomplete")).toBe(
        "new-password",
      );
    });
  });
});

describe("DashboardPage logout", () => {
  it("goes to /login after the server confirms", async () => {
    const ctrl = configure();
    const auth = TestBed.inject(AuthService);
    auth.user.set(USER);
    const navigate = vi
      .spyOn(TestBed.inject(Router), "navigateByUrl")
      .mockResolvedValue(true);
    const fixture = TestBed.createComponent(DashboardPage);
    ctrl.expectOne("/api/forms").flush({ forms: [] });

    const done = fixture.componentInstance.logout();
    ctrl
      .expectOne("/api/auth/logout")
      .flush(null, { status: 204, statusText: "No Content" });
    await done;

    expect(auth.user()).toBeNull();
    expect(navigate).toHaveBeenCalledWith("/login");
  });

  it.each([500, 0])(
    "stays signed in and shows an error when logout fails (status %i)",
    async (status) => {
      const ctrl = configure();
      const auth = TestBed.inject(AuthService);
      auth.user.set(USER);
      const navigate = vi
        .spyOn(TestBed.inject(Router), "navigateByUrl")
        .mockResolvedValue(true);
      const fixture = TestBed.createComponent(DashboardPage);
      ctrl.expectOne("/api/forms").flush({ forms: [] });
      fixture.detectChanges();

      const done = fixture.componentInstance.logout();
      const request = ctrl.expectOne("/api/auth/logout");
      if (status === 0) {
        request.error(new ProgressEvent("error"));
      } else {
        request.flush({}, { status, statusText: "Server Error" });
      }
      await done;
      fixture.detectChanges();

      expect(auth.user()).toEqual(USER);
      expect(navigate).not.toHaveBeenCalled();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain(
        "Something went wrong. Try again.",
      );
    },
  );
});
