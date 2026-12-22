import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed, type ComponentFixture } from "@angular/core/testing";
import { ActivatedRoute, convertToParamMap, provideRouter } from "@angular/router";
import { afterEach, describe, expect, it } from "vitest";
import { authInterceptor } from "../auth/auth.interceptor";
import type { Form } from "../forms/form-types";
import { ResponsesPageComponent } from "./responses.page";
import type { ResponsesPage } from "./responses-table";

const FORM: Form = {
  id: "f1",
  title: "Survey",
  description: null,
  status: "PUBLISHED",
  thankYouMessage: "",
  slug: "survey",
  isCanonical: false,
  createdAt: "",
  updatedAt: "",
  fields: [],
};

function configure(): HttpTestingController {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: "f1" }) } } },
    ],
  });
  return TestBed.inject(HttpTestingController);
}

async function settle(fixture: ComponentFixture<ResponsesPageComponent>): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

function root(fixture: ComponentFixture<ResponsesPageComponent>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

async function open(page: ResponsesPage): Promise<{ fixture: ComponentFixture<ResponsesPageComponent>; ctrl: HttpTestingController }> {
  const ctrl = configure();
  const fixture = TestBed.createComponent(ResponsesPageComponent);
  fixture.detectChanges();
  ctrl.expectOne("/api/forms/f1").flush({ form: FORM });
  const request = ctrl.expectOne((req) => req.url === "/api/forms/f1/submissions");
  expect(request.request.params.get("page")).toBe("1");
  expect(request.request.params.get("pageSize")).toBe("25");
  request.flush(page);
  await settle(fixture);
  return { fixture, ctrl };
}

afterEach(() => {
  TestBed.inject(HttpTestingController).verify();
});

describe("ResponsesPageComponent", () => {
  it("shows an empty state with Copy link and no export", async () => {
    const { fixture } = await open({ columns: [{ header: "Name", type: "SHORT_TEXT" }], rows: [], total: 0, page: 1, pageSize: 25, lastSubmittedAt: null });
    const element = root(fixture);
    expect(element.querySelector('[data-testid="empty"]')?.textContent).toContain("No responses yet.");
    expect(element.textContent).toContain("Copy link");
    expect(element.querySelector('[data-testid="export-csv"]')).toBeNull();
    expect(element.querySelector('[data-testid="total"]')?.textContent?.trim()).toBe("0");
    expect(element.querySelector('[data-testid="last"]')?.textContent).toContain("None yet");
  });

  it("shows the summary, the table from the columns and rows, and a plain export link", async () => {
    const { fixture } = await open({
      columns: [
        { header: "Name", type: "SHORT_TEXT" },
        { header: "Tags", type: "CHECKBOXES" },
        { header: "Score", type: "NUMBER" },
      ],
      rows: [
        { id: "s2", submittedAt: "2026-02-02T10:00:00.000Z", values: ["Bo", ["a", "b"], -5] },
        { id: "s1", submittedAt: "2026-02-01T09:30:00.000Z", values: ["Ada", null, 3] },
      ],
      total: 2,
      page: 1,
      pageSize: 25,
      lastSubmittedAt: "2026-02-02T10:00:00.000Z",
    });
    const element = root(fixture);
    expect(element.querySelector('[data-testid="total"]')?.textContent?.trim()).toBe("2");
    expect(element.querySelector('[data-testid="last"]')?.textContent).toContain("Feb 2, 2026");
    const headers = Array.from(element.querySelectorAll("th")).map((th) => th.textContent?.trim());
    expect(headers).toEqual(["Submitted at", "Name", "Tags", "Score"]);
    const cells = Array.from(element.querySelectorAll("tbody tr")).map((tr) => Array.from(tr.querySelectorAll("td")).map((td) => td.textContent?.trim()));
    expect(cells[0]?.slice(1)).toEqual(["Bo", "a, b", "-5"]);
    expect(cells[1]?.slice(1)).toEqual(["Ada", "", "3"]);
    const link = element.querySelector<HTMLAnchorElement>('[data-testid="export-csv"]');
    expect(link?.getAttribute("href")).toBe("/api/forms/f1/submissions/export.csv");
    expect(link?.hasAttribute("download")).toBe(true);
  });

  it("pages through the responses", async () => {
    const { fixture, ctrl } = await open({
      columns: [{ header: "Name", type: "SHORT_TEXT" }],
      rows: [{ id: "s1", submittedAt: "2026-02-01T09:30:00.000Z", values: ["Ada"] }],
      total: 40,
      page: 1,
      pageSize: 25,
      lastSubmittedAt: "2026-02-01T09:30:00.000Z",
    });
    const element = root(fixture);
    expect(element.querySelector('[data-testid="page-label"]')?.textContent).toContain("Page 1 of 2");
    expect(element.querySelector<HTMLButtonElement>('[data-testid="previous"]')?.disabled).toBe(true);
    element.querySelector<HTMLButtonElement>('[data-testid="next"]')?.click();
    const request = ctrl.expectOne((req) => req.url === "/api/forms/f1/submissions");
    expect(request.request.params.get("page")).toBe("2");
    request.flush({
      columns: [{ header: "Name", type: "SHORT_TEXT" }],
      rows: [{ id: "s0", submittedAt: "2026-01-01T09:30:00.000Z", values: ["Old"] }],
      total: 40,
      page: 2,
      pageSize: 25,
      lastSubmittedAt: "2026-02-01T09:30:00.000Z",
    });
    await settle(fixture);
    expect(element.querySelector('[data-testid="page-label"]')?.textContent).toContain("Page 2 of 2");
    expect(element.querySelector<HTMLButtonElement>('[data-testid="next"]')?.disabled).toBe(true);
    expect(element.textContent).toContain("Old");
  });

  it("shows not-found for a form that is missing", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(ResponsesPageComponent);
    fixture.detectChanges();
    ctrl.expectOne("/api/forms/f1").flush({ error: { code: "NOT_FOUND" } }, { status: 404, statusText: "Not Found" });
    ctrl
      .expectOne((req) => req.url === "/api/forms/f1/submissions")
      .flush({ error: { code: "NOT_FOUND" } }, { status: 404, statusText: "Not Found" });
    await settle(fixture);
    expect(root(fixture).textContent).toContain("This form was not found.");
  });
});
