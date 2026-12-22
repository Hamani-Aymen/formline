import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed, type ComponentFixture } from "@angular/core/testing";
import { Router, provideRouter } from "@angular/router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authInterceptor } from "../auth/auth.interceptor";
import { DRAFT_LINK_NOTE, type Form, type FormSummary } from "../forms/form-types";
import { DashboardPage } from "./dashboard.page";

function summary(overrides: Partial<FormSummary> = {}): FormSummary {
  return {
    id: "f1",
    title: "Customer survey",
    description: null,
    status: "DRAFT",
    slug: "customer-survey",
    isCanonical: false,
    responseCount: 0,
    createdAt: "2026-01-02T03:04:05.000Z",
    updatedAt: "2026-01-02T03:04:05.000Z",
    ...overrides,
  };
}

function configure(): HttpTestingController {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
  });
  return TestBed.inject(HttpTestingController);
}

async function settle(fixture: ComponentFixture<DashboardPage>): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

function root(fixture: ComponentFixture<DashboardPage>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

function click(fixture: ComponentFixture<DashboardPage>, selector: string): void {
  const element = root(fixture).querySelector<HTMLElement>(selector);
  if (element === null) {
    throw new Error(`missing ${selector}`);
  }
  element.click();
}

async function open(forms: FormSummary[]): Promise<{ fixture: ComponentFixture<DashboardPage>; ctrl: HttpTestingController }> {
  const ctrl = configure();
  const fixture = TestBed.createComponent(DashboardPage);
  fixture.detectChanges();
  ctrl.expectOne("/api/forms").flush({ forms });
  await settle(fixture);
  return { fixture, ctrl };
}

afterEach(() => {
  TestBed.inject(HttpTestingController).verify();
});

describe("DashboardPage forms", () => {
  it("shows an empty state", async () => {
    const { fixture } = await open([]);
    expect(root(fixture).querySelector('[data-testid="empty"]')).not.toBeNull();
  });

  it("lists each form with its status, response count and actions", async () => {
    const { fixture } = await open([
      summary({ id: "a", title: "First", status: "PUBLISHED", responseCount: 1 }),
      summary({ id: "b", title: "Second", status: "DRAFT", responseCount: 3 }),
    ]);
    const text = root(fixture).textContent ?? "";
    expect(text).toContain("First");
    expect(text).toContain("Published");
    expect(text).toContain("1 response");
    expect(text).toContain("Second");
    expect(text).toContain("Draft");
    expect(text).toContain("3 responses");
    expect(text).toContain("Jan 2, 2026");
    const links = Array.from(root(fixture).querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(links).toContain("/forms/a/edit");
    expect(links).toContain("/forms/b/responses");
  });

  it("offers no Delete for a canonical form", async () => {
    const { fixture } = await open([summary({ id: "c", isCanonical: true, status: "PUBLISHED" }), summary({ id: "d" })]);
    expect(root(fixture).querySelector('[data-testid="form-c"] [data-testid="delete"]')).toBeNull();
    expect(root(fixture).querySelector('[data-testid="form-d"] [data-testid="delete"]')).not.toBeNull();
  });

  it("asks for confirmation before deleting, then removes the form from the list", async () => {
    const { fixture, ctrl } = await open([summary({ id: "d", title: "Doomed" })]);
    click(fixture, '[data-testid="delete"]');
    fixture.detectChanges();
    expect(ctrl.match("/api/forms/d")).toHaveLength(0);
    click(fixture, '[data-testid="confirm-delete"]');
    ctrl.expectOne({ method: "DELETE", url: "/api/forms/d" }).flush(null, { status: 204, statusText: "No Content" });
    await settle(fixture);
    expect(root(fixture).textContent).not.toContain("Doomed");
    expect(root(fixture).querySelector('[data-testid="empty"]')).not.toBeNull();
  });

  it("duplicates a form and reloads the list", async () => {
    const { fixture, ctrl } = await open([summary({ id: "a" })]);
    const buttons = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>("button")).filter((b) => b.textContent?.trim() === "Duplicate");
    buttons[0]?.click();
    ctrl.expectOne({ method: "POST", url: "/api/forms/a/duplicate" }).flush({ form: {} });
    await new Promise((resolve) => setTimeout(resolve, 0));
    ctrl.expectOne("/api/forms").flush({ forms: [summary({ id: "a" }), summary({ id: "a2", title: "Copy of Customer survey" })] });
    await settle(fixture);
    expect(root(fixture).textContent).toContain("Copy of Customer survey");
  });
});

describe("DashboardPage Copy Link", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function stubClipboard(): string[] {
    const written: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (text: string): Promise<void> => {
          written.push(text);
          return Promise.resolve();
        },
      },
      configurable: true,
    });
    return written;
  }

  async function copy(fixture: ComponentFixture<DashboardPage>, id: string): Promise<void> {
    const button = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>(`[data-testid="form-${id}"] button`)).find(
      (candidate) => candidate.textContent?.trim() === "Copy Link",
    );
    button?.click();
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
    fixture.detectChanges();
  }

  const note = (fixture: ComponentFixture<DashboardPage>, id: string): HTMLElement | null =>
    root(fixture).querySelector<HTMLElement>(`[data-testid="form-${id}"] [data-testid="draft-link-note"]`);

  it("copies a draft link and says the link works after publishing, on that form only", async () => {
    const written = stubClipboard();
    const { fixture } = await open([summary({ id: "a", status: "DRAFT", slug: "draft-one" }), summary({ id: "b", status: "DRAFT", slug: "draft-two" })]);
    expect(note(fixture, "a")).toBeNull();
    await copy(fixture, "a");
    expect(written).toEqual([`${window.location.origin}/f/draft-one`]);
    expect(note(fixture, "a")?.textContent?.trim()).toBe(DRAFT_LINK_NOTE);
    expect(note(fixture, "b")).toBeNull();
    expect(root(fixture).textContent).toContain("Copied");
  });

  it("gives no note for a published form", async () => {
    stubClipboard();
    const { fixture } = await open([summary({ id: "p", status: "PUBLISHED" })]);
    await copy(fixture, "p");
    expect(root(fixture).textContent).toContain("Copied");
    expect(note(fixture, "p")).toBeNull();
  });

  it("shows Copied for 2 seconds on a published form and keeps the draft note for 6", async () => {
    stubClipboard();
    const { fixture } = await open([summary({ id: "p", status: "PUBLISHED" }), summary({ id: "d", status: "DRAFT" })]);
    vi.useFakeTimers();
    await copy(fixture, "p");
    vi.advanceTimersByTime(1999);
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain("Copied");
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(root(fixture).textContent).not.toContain("Copied");

    await copy(fixture, "d");
    vi.advanceTimersByTime(5999);
    fixture.detectChanges();
    expect(note(fixture, "d")).not.toBeNull();
    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(note(fixture, "d")).toBeNull();
  });
});

describe("DashboardPage new form", () => {
  function newForm(id: string): Form {
    return {
      id,
      title: "t",
      description: null,
      status: "DRAFT",
      thankYouMessage: "",
      slug: "t",
      isCanonical: false,
      createdAt: "",
      updatedAt: "",
      fields: [],
    };
  }

  it("asks for a title first and creates the form with it", async () => {
    const { fixture, ctrl } = await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
    click(fixture, '[data-testid="new-form"]');
    fixture.detectChanges();
    const input = root(fixture).querySelector<HTMLInputElement>("#new-form-title");
    expect(input).not.toBeNull();
    if (input === null) {
      return;
    }
    input.value = "  Event signup  ";
    input.dispatchEvent(new Event("input"));
    root(fixture).querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    const request = ctrl.expectOne({ method: "POST", url: "/api/forms" });
    expect(request.request.body).toEqual({ title: "Event signup" });
    request.flush({ form: newForm("new1") });
    await settle(fixture);
    expect(navigate).toHaveBeenCalledWith(["/forms", "new1", "edit"]);
  });

  it("lets the title be skipped: the form is created without a title", async () => {
    const { fixture, ctrl } = await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
    click(fixture, '[data-testid="new-form"]');
    fixture.detectChanges();
    click(fixture, '[data-testid="skip-title"]');
    const request = ctrl.expectOne({ method: "POST", url: "/api/forms" });
    expect(request.request.body).toEqual({});
    request.flush({ form: newForm("new2") });
    await settle(fixture);
    expect(navigate).toHaveBeenCalledWith(["/forms", "new2", "edit"]);
  });

  it("creates the form without a title when the field is left blank", async () => {
    const { fixture, ctrl } = await open([]);
    vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
    click(fixture, '[data-testid="new-form"]');
    fixture.detectChanges();
    root(fixture).querySelector("form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    const request = ctrl.expectOne({ method: "POST", url: "/api/forms" });
    expect(request.request.body).toEqual({});
    request.flush({ form: newForm("new3") });
    await settle(fixture);
  });

  it("shows an error and stays on the page when creating fails", async () => {
    const { fixture, ctrl } = await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), "navigate").mockResolvedValue(true);
    click(fixture, '[data-testid="new-form"]');
    fixture.detectChanges();
    click(fixture, '[data-testid="skip-title"]');
    ctrl.expectOne({ method: "POST", url: "/api/forms" }).flush({ error: { code: "INTERNAL_ERROR" } }, { status: 500, statusText: "Server Error" });
    await settle(fixture);
    expect(navigate).not.toHaveBeenCalled();
    expect(root(fixture).textContent).toContain("Something went wrong. Try again.");
  });
});
