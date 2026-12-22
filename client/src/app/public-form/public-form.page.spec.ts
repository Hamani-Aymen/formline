import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed, type ComponentFixture } from "@angular/core/testing";
import { ActivatedRoute, convertToParamMap, provideRouter } from "@angular/router";
import { afterEach, describe, expect, it } from "vitest";
import { authInterceptor } from "../auth/auth.interceptor";
import { PublicFormPage } from "./public-form.page";

const FORM = {
  title: "Feedback",
  description: "Tell us more",
  fields: [
    { id: "name", type: "SHORT_TEXT", label: "Name", placeholder: null, required: true, options: null },
    { id: "mail", type: "EMAIL", label: "Email", placeholder: null, required: false, options: null },
    { id: "rate", type: "RATING", label: "Rating", placeholder: null, required: false, options: null },
    { id: "age", type: "NUMBER", label: "Age", placeholder: null, required: false, options: null },
  ],
};

function configure(slug = "feedback"): HttpTestingController {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ slug }) } } },
    ],
  });
  return TestBed.inject(HttpTestingController);
}

async function settle(fixture: ComponentFixture<PublicFormPage>): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

function root(fixture: ComponentFixture<PublicFormPage>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

async function openForm(): Promise<{ fixture: ComponentFixture<PublicFormPage>; ctrl: HttpTestingController }> {
  const ctrl = configure();
  const fixture = TestBed.createComponent(PublicFormPage);
  fixture.detectChanges();
  ctrl.expectOne("/api/public/forms/feedback").flush({ form: FORM });
  await settle(fixture);
  return { fixture, ctrl };
}

function type(fixture: ComponentFixture<PublicFormPage>, selector: string, value: string): void {
  const input = root(fixture).querySelector<HTMLInputElement>(selector);
  if (input === null) {
    throw new Error(`missing ${selector}`);
  }
  input.value = value;
  input.dispatchEvent(new Event("input"));
}

function submit(fixture: ComponentFixture<PublicFormPage>): void {
  root(fixture).querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
}

afterEach(() => {
  TestBed.inject(HttpTestingController).verify();
});

describe("PublicFormPage", () => {
  it("shows the form and the Built with Formline footer", async () => {
    const { fixture } = await openForm();
    const text = root(fixture).textContent ?? "";
    expect(text).toContain("Feedback");
    expect(text).toContain("Tell us more");
    expect(text).toContain("Name");
    expect(text).toContain("Built with Formline");
  });

  it("shows a not-available state for a missing or unpublished form", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(PublicFormPage);
    fixture.detectChanges();
    ctrl.expectOne("/api/public/forms/feedback").flush({ error: { code: "NOT_FOUND" } }, { status: 404, statusText: "Not Found" });
    await settle(fixture);
    expect(root(fixture).textContent).toContain("This form is not available.");
    expect(root(fixture).querySelector("form")).toBeNull();
  });

  it("validates inline and sends nothing while a required answer is missing", async () => {
    const { fixture } = await openForm();
    type(fixture, "#fill-mail", "not-an-email");
    submit(fixture);
    fixture.detectChanges();
    const text = root(fixture).textContent ?? "";
    expect(text).toContain("This field is required.");
    expect(text).toContain("Enter a valid email address.");
  });

  it("submits the answers, shows a loading state, then the thank-you message", async () => {
    const { fixture, ctrl } = await openForm();
    type(fixture, "#fill-name", "Ada");
    type(fixture, "#fill-mail", " ada@example.com ");
    submit(fixture);
    fixture.detectChanges();
    const request = ctrl.expectOne({ method: "POST", url: "/api/public/forms/feedback/submissions" });
    expect(request.request.body).toEqual({ answers: { name: "Ada", mail: "ada@example.com" } });
    expect(request.request.headers.get("X-Formline-Request")).toBe("1");
    expect(root(fixture).querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
    expect(root(fixture).textContent).toContain("Submitting");
    request.flush({ thankYouMessage: "Thanks for helping!" });
    await settle(fixture);
    expect(root(fixture).textContent).toContain("Thanks for helping!");
    expect(root(fixture).querySelector("form")).toBeNull();
  });

  it("shows server field messages and keeps the form on a validation failure", async () => {
    const { fixture, ctrl } = await openForm();
    type(fixture, "#fill-name", "Ada");
    submit(fixture);
    ctrl
      .expectOne({ method: "POST", url: "/api/public/forms/feedback/submissions" })
      .flush(
        { error: { code: "VALIDATION_FAILED", details: { fields: [{ path: "answers.mail", code: "FIELD_INVALID" }] } } },
        { status: 400, statusText: "Bad Request" },
      );
    await settle(fixture);
    expect(root(fixture).querySelector("form")).not.toBeNull();
    expect(root(fixture).textContent).toContain("This answer is not valid.");
  });

  it("switches to not-available when the form was unpublished before the submit", async () => {
    const { fixture, ctrl } = await openForm();
    type(fixture, "#fill-name", "Ada");
    submit(fixture);
    ctrl
      .expectOne({ method: "POST", url: "/api/public/forms/feedback/submissions" })
      .flush({ error: { code: "NOT_FOUND" } }, { status: 404, statusText: "Not Found" });
    await settle(fixture);
    expect(root(fixture).textContent).toContain("This form is not available.");
  });

  it("explains a rate limit", async () => {
    const { fixture, ctrl } = await openForm();
    type(fixture, "#fill-name", "Ada");
    submit(fixture);
    ctrl
      .expectOne({ method: "POST", url: "/api/public/forms/feedback/submissions" })
      .flush({ error: { code: "RATE_LIMITED" } }, { status: 429, statusText: "Too Many Requests" });
    await settle(fixture);
    expect(root(fixture).textContent).toContain("Too many submissions. Try again in a minute.");
  });

  it("drops a server message as soon as that field is edited and keeps the others", async () => {
    const { fixture, ctrl } = await openForm();
    type(fixture, "#fill-name", "Ada");
    type(fixture, "#fill-mail", "ada@example.com");
    submit(fixture);
    ctrl
      .expectOne({ method: "POST", url: "/api/public/forms/feedback/submissions" })
      .flush(
        {
          error: {
            code: "VALIDATION_FAILED",
            details: {
              fields: [
                { path: "answers.mail", code: "FIELD_INVALID" },
                { path: "answers.name", code: "FIELD_TOO_LONG" },
              ],
            },
          },
        },
        { status: 400, statusText: "Bad Request" },
      );
    await settle(fixture);
    expect(root(fixture).textContent).toContain("This answer is not valid.");
    expect(root(fixture).textContent).toContain("This answer is too long.");

    type(fixture, "#fill-mail", "ada@example.org");
    fixture.detectChanges();
    expect(root(fixture).textContent).not.toContain("This answer is not valid.");
    expect(root(fixture).textContent).toContain("This answer is too long.");
  });

  it("explains a problem with a field that is not on the page instead of doing nothing", async () => {
    const { fixture, ctrl } = await openForm();
    type(fixture, "#fill-name", "Ada");
    submit(fixture);
    ctrl
      .expectOne({ method: "POST", url: "/api/public/forms/feedback/submissions" })
      .flush(
        { error: { code: "VALIDATION_FAILED", details: { fields: [{ path: "answers.added-later", code: "FIELD_REQUIRED" }] } } },
        { status: 400, statusText: "Bad Request" },
      );
    await settle(fixture);
    expect(root(fixture).textContent).toContain("This form was changed after you opened it. Reload the page and try again.");
  });

  it("disables every control while a submission is in flight", async () => {
    const { fixture, ctrl } = await openForm();
    type(fixture, "#fill-name", "Ada");
    submit(fixture);
    fixture.detectChanges();
    const controls = Array.from(root(fixture).querySelectorAll<HTMLInputElement | HTMLButtonElement>("input, textarea, select, button"));
    expect(controls.length).toBeGreaterThan(5);
    expect(controls.every((control) => control.disabled)).toBe(true);
    ctrl
      .expectOne({ method: "POST", url: "/api/public/forms/feedback/submissions" })
      .flush({ error: { code: "RATE_LIMITED" } }, { status: 429, statusText: "Too Many Requests" });
    await settle(fixture);
    expect(root(fixture).querySelector<HTMLInputElement>("#fill-name")?.disabled).toBe(false);
  });

  it("reports text typed into a number input instead of dropping the answer", async () => {
    const { fixture } = await openForm();
    type(fixture, "#fill-name", "Ada");
    const age = root(fixture).querySelector<HTMLInputElement>("#fill-age");
    expect(age).not.toBeNull();
    if (age !== null) {
      // The browser reports "" for text such as "12e" and flags it through validity.badInput.
      Object.defineProperty(age, "validity", { value: { badInput: true } });
      age.value = "";
      age.dispatchEvent(new Event("input"));
    }
    submit(fixture);
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain("Enter a number.");
  });});
