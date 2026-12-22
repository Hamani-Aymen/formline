import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from "@angular/common/http/testing";
import { TestBed, type ComponentFixture } from "@angular/core/testing";
import { ActivatedRoute, convertToParamMap, provideRouter } from "@angular/router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authInterceptor } from "../auth/auth.interceptor";
import { DRAFT_LINK_NOTE, type Form } from "../forms/form-types";
import { BLOB_URL_LIFETIME_MS, EXPORT_TOO_LARGE_MESSAGE, ResponsesPageComponent } from "./responses.page";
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

function query<T extends HTMLElement = HTMLElement>(fixture: ComponentFixture<ResponsesPageComponent>, testId: string): T {
  const element = root(fixture).querySelector<T>(`[data-testid="${testId}"]`);
  if (element === null) {
    throw new Error(`missing ${testId}`);
  }
  return element;
}

async function open(
  page: ResponsesPage,
  loaded: Form = FORM,
): Promise<{ fixture: ComponentFixture<ResponsesPageComponent>; ctrl: HttpTestingController }> {
  const ctrl = configure();
  const fixture = TestBed.createComponent(ResponsesPageComponent);
  fixture.detectChanges();
  ctrl.expectOne("/api/forms/f1").flush({ form: loaded });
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

  it("shows the summary, the table from the columns and rows, and an export button", async () => {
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
    const button = element.querySelector<HTMLButtonElement>('[data-testid="export-csv"]');
    expect(button?.tagName).toBe("BUTTON");
    expect(button?.textContent?.trim()).toBe("Export CSV");
  });

  describe("export", () => {
    const WITH_ROWS: ResponsesPage = {
      columns: [{ header: "Name", type: "SHORT_TEXT" }],
      rows: [{ id: "s1", submittedAt: "2026-02-01T09:30:00.000Z", values: ["Ada"] }],
      total: 1,
      page: 1,
      pageSize: 25,
      lastSubmittedAt: "2026-02-01T09:30:00.000Z",
    };
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;

    afterEach(() => {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      vi.restoreAllMocks();
    });

    function exportRequest(ctrl: HttpTestingController): TestRequest {
      const request = ctrl.expectOne("/api/forms/f1/submissions/export.csv");
      expect(request.request.responseType).toBe("blob");
      return request;
    }

    it("downloads the file under the form name", async () => {
      const { fixture, ctrl } = await open(WITH_ROWS);
      const created: Blob[] = [];
      URL.createObjectURL = (blob: Blob | MediaSource): string => {
        created.push(blob as Blob);
        return "blob:csv";
      };
      const revoke = vi.fn();
      URL.revokeObjectURL = revoke;
      const names: string[] = [];
      const attachedWhenClicked: boolean[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
        names.push(`${this.download}|${this.href}`);
        attachedWhenClicked.push(this.isConnected);
      });
      // Capture the deferred revoke instead of waiting for it; everything else keeps its real timer.
      const realSetTimeout = globalThis.setTimeout;
      const revokeLater: (() => void)[] = [];
      vi.spyOn(globalThis, "setTimeout").mockImplementation(((handler: () => void, delay?: number) => {
        if (delay === BLOB_URL_LIFETIME_MS) {
          revokeLater.push(handler);
          return 0;
        }
        return realSetTimeout(handler, delay);
      }) as typeof setTimeout);

      query(fixture, "export-csv").click();
      fixture.detectChanges();
      expect(query<HTMLButtonElement>(fixture, "export-csv").disabled).toBe(true);
      exportRequest(ctrl).flush(new Blob(["a,b"], { type: "text/csv" }));
      await settle(fixture);

      expect(names).toEqual(["survey-responses.csv|blob:csv"]);
      expect(attachedWhenClicked).toEqual([true]);
      expect(document.querySelector("a[download]")).toBeNull();
      expect(created).toHaveLength(1);
      // The link is still valid right after the click, and revoked only once its lifetime is over.
      expect(revoke).not.toHaveBeenCalled();
      expect(revokeLater).toHaveLength(1);
      revokeLater[0]?.();
      expect(revoke).toHaveBeenCalledWith("blob:csv");
      expect(root(fixture).querySelector('[data-testid="export-error"]')).toBeNull();
      expect(query<HTMLButtonElement>(fixture, "export-csv").disabled).toBe(false);
    });

    it("explains a 413 and downloads nothing", async () => {
      const { fixture, ctrl } = await open(WITH_ROWS);
      const create = vi.fn(() => "blob:never");
      URL.createObjectURL = create;
      query(fixture, "export-csv").click();
      exportRequest(ctrl).flush(new Blob([JSON.stringify({ error: { code: "EXPORT_TOO_LARGE" } })]), { status: 413, statusText: "Payload Too Large" });
      await settle(fixture);
      expect(query(fixture, "export-error").textContent?.trim()).toBe(EXPORT_TOO_LARGE_MESSAGE);
      expect(create).not.toHaveBeenCalled();
      expect(query<HTMLButtonElement>(fixture, "export-csv").disabled).toBe(false);
    });

    it("shows the generic message for any other failure, and clears it on the next try", async () => {
      const { fixture, ctrl } = await open(WITH_ROWS);
      query(fixture, "export-csv").click();
      exportRequest(ctrl).error(new ProgressEvent("error"));
      await settle(fixture);
      expect(query(fixture, "export-error").textContent?.trim()).toBe("Something went wrong. Try again.");
      query(fixture, "export-csv").click();
      fixture.detectChanges();
      expect(root(fixture).querySelector('[data-testid="export-error"]')).toBeNull();
      exportRequest(ctrl).error(new ProgressEvent("error"));
      await settle(fixture);
    });
  });

  it("tells the owner of a draft that the link works after publishing, once the link is copied", async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, "clipboard", { value: { writeText: (text: string) => { written.push(text); return Promise.resolve(); } }, configurable: true });
    const { fixture } = await open(
      { columns: [{ header: "Name", type: "SHORT_TEXT" }], rows: [], total: 0, page: 1, pageSize: 25, lastSubmittedAt: null },
      { ...FORM, status: "DRAFT" },
    );
    expect(root(fixture).querySelector('[data-testid="draft-link-note"]')).toBeNull();
    const copy = Array.from(root(fixture).querySelectorAll("button")).find((button) => button.textContent?.includes("Copy link"));
    copy?.click();
    await settle(fixture);
    expect(written).toEqual([`${window.location.origin}/f/survey`]);
    expect(query(fixture, "draft-link-note").textContent?.trim()).toBe(DRAFT_LINK_NOTE);
  });

  it("gives no draft note for a published form", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.resolve() }, configurable: true });
    const { fixture } = await open({ columns: [], rows: [], total: 0, page: 1, pageSize: 25, lastSubmittedAt: null });
    Array.from(root(fixture).querySelectorAll("button")).find((button) => button.textContent?.includes("Copy link"))?.click();
    await settle(fixture);
    expect(root(fixture).textContent).toContain("Copied");
    expect(root(fixture).querySelector('[data-testid="draft-link-note"]')).toBeNull();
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
