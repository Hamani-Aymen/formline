import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authInterceptor } from "../auth/auth.interceptor";
import { AuthService } from "../auth/auth.service";
import { DEMO_EMAIL, DEMO_PASSWORD, LoginPage } from "./login.page";
import { RegisterPage } from "./register.page";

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

afterEach(() => {
  TestBed.inject(HttpTestingController).verify();
});

describe("LoginPage", () => {
  it("Use Demo Account fills both fields and sends nothing", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(LoginPage);
    const root = fixture.nativeElement as HTMLElement;
    const navigate = vi.spyOn(TestBed.inject(Router), "navigateByUrl");
    fixture.detectChanges();

    const demo = Array.from(root.querySelectorAll("button")).find((b) => b.textContent.includes("Use Demo Account"));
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
    ctrl.expectOne("/api/auth/login").flush(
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
    const navigate = vi.spyOn(TestBed.inject(Router), "navigateByUrl").mockResolvedValue(true);
    fixture.componentInstance.email.set("a@example.com");
    fixture.componentInstance.password.set("some password value");

    const submit = fixture.componentInstance.submit(new Event("submit"));
    ctrl.expectOne("/api/auth/login").flush({ user: { id: "u1", email: "a@example.com", name: "A" } });
    await submit;

    expect(TestBed.inject(AuthService).user()?.id).toBe("u1");
    expect(navigate).toHaveBeenCalledWith("/dashboard");
  });
});

describe("RegisterPage", () => {
  it("shows the password helper text", () => {
    configure();
    const fixture = TestBed.createComponent(RegisterPage);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain("At least 15 characters");
  });

  it("maps field issues and does not navigate on failure", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(RegisterPage);
    const navigate = vi.spyOn(TestBed.inject(Router), "navigateByUrl");
    fixture.detectChanges();

    const submit = fixture.componentInstance.submit(new Event("submit"));
    ctrl.expectOne("/api/auth/register").flush(
      { error: { code: "VALIDATION_FAILED", details: { fields: [{ path: "password", code: "PASSWORD_TOO_SHORT" }] } } },
      { status: 400, statusText: "Bad Request" },
    );
    await submit;
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain("Use at least 15 characters.");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("goes to /dashboard after a 201 without calling /me", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(RegisterPage);
    const navigate = vi.spyOn(TestBed.inject(Router), "navigateByUrl").mockResolvedValue(true);

    const submit = fixture.componentInstance.submit(new Event("submit"));
    ctrl.expectOne("/api/auth/register").flush({ user: { id: "u2", email: "b@example.com", name: "B" } }, { status: 201, statusText: "Created" });
    await submit;

    expect(TestBed.inject(AuthService).user()?.email).toBe("b@example.com");
    expect(navigate).toHaveBeenCalledWith("/dashboard");
    ctrl.expectNone("/api/auth/me");
  });
});
