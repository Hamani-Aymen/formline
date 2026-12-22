import { HttpClient, provideHttpClient, withInterceptors } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from "@angular/common/http/testing";
import { TestBed, type ComponentFixture } from "@angular/core/testing";
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from "@angular/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authInterceptor } from "../auth/auth.interceptor";
import { AuthService } from "../auth/auth.service";
import type { Form } from "../forms/form-types";
import { AUTOSAVE_DELAY_MS, BuilderPage } from "./builder.page";
import { leaveBuilderGuard } from "./leave.guard";

function form(overrides: Partial<Form> = {}): Form {
  return {
    id: "f1",
    title: "Survey",
    description: null,
    status: "DRAFT",
    thankYouMessage: "Thanks",
    slug: "survey",
    isCanonical: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    fields: [{ id: "a", type: "SHORT_TEXT", label: "Name", placeholder: null, required: false, options: null, order: 0 }],
    ...overrides,
  };
}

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

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
  }
}

/** Moves the fake clock, then lets the save queue start its request. */
async function advance(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await flushMicrotasks();
}

function root(fixture: ComponentFixture<BuilderPage>): HTMLElement {
  return fixture.nativeElement as HTMLElement;
}

async function open(loaded: Form): Promise<{ fixture: ComponentFixture<BuilderPage>; ctrl: HttpTestingController }> {
  const ctrl = configure();
  const fixture = TestBed.createComponent(BuilderPage);
  fixture.detectChanges();
  ctrl.expectOne("/api/forms/f1").flush({ form: loaded });
  await flushMicrotasks();
  fixture.detectChanges();
  return { fixture, ctrl };
}

function query<T extends HTMLElement>(fixture: ComponentFixture<BuilderPage>, selector: string): T {
  const element = root(fixture).querySelector<T>(selector);
  if (element === null) {
    throw new Error(`missing ${selector}`);
  }
  return element;
}

function typeInto(fixture: ComponentFixture<BuilderPage>, selector: string, value: string): void {
  const input = query<HTMLInputElement>(fixture, selector);
  input.value = value;
  input.dispatchEvent(new Event("input"));
  fixture.detectChanges();
}

function status(fixture: ComponentFixture<BuilderPage>): string {
  return query(fixture, '[data-testid="save-status"]').textContent?.trim() ?? "";
}

function savedForm(sent: Form, overrides: Partial<Form> = {}): Form {
  return { ...sent, updatedAt: "2026-01-01T00:00:05.000Z", ...overrides };
}

function expectSave(ctrl: HttpTestingController): TestRequest {
  return ctrl.expectOne({ method: "PUT", url: "/api/forms/f1" });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  TestBed.inject(HttpTestingController).verify();
});

describe("BuilderPage", () => {
  it("loads the form into the editor", async () => {
    const { fixture } = await open(form({ description: "About" }));
    expect(query<HTMLInputElement>(fixture, "#form-title").value).toBe("Survey");
    expect(query<HTMLTextAreaElement>(fixture, "#form-description").value).toBe("About");
    expect(query<HTMLInputElement>(fixture, '[aria-label="Label of block 1"]').value).toBe("Name");
    expect(status(fixture)).toBe("Saved");
  });

  it("shows a not-found state for a missing form", async () => {
    const ctrl = configure();
    const fixture = TestBed.createComponent(BuilderPage);
    fixture.detectChanges();
    ctrl.expectOne("/api/forms/f1").flush({ error: { code: "NOT_FOUND" } }, { status: 404, statusText: "Not Found" });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain("This form was not found.");
  });

  it("autosaves the whole form after a pause and merges the saved revision and ids", async () => {
    const { fixture, ctrl } = await open(form());
    typeInto(fixture, "#form-title", "Renamed");
    expect(status(fixture)).toBe("Unsaved changes");
    await advance(AUTOSAVE_DELAY_MS - 1);
    ctrl.expectNone("/api/forms/f1");
    await advance(1);
    const request = expectSave(ctrl);
    expect(request.request.body).toMatchObject({ title: "Renamed", updatedAt: "2026-01-01T00:00:00.000Z", status: "DRAFT" });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(status(fixture)).toBe("Saving…");
    request.flush({ form: savedForm(form({ title: "Renamed" })) });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(status(fixture)).toBe("Saved");
  });

  it("keeps one save in flight and sends what was typed meanwhile in one follow-up with the new revision", async () => {
    const { fixture, ctrl } = await open(form());
    typeInto(fixture, "#form-title", "One");
    await advance(AUTOSAVE_DELAY_MS);
    const first = expectSave(ctrl);
    await flushMicrotasks();

    typeInto(fixture, "#form-title", "Two");
    typeInto(fixture, "#form-title", "Three");
    await advance(AUTOSAVE_DELAY_MS);
    ctrl.expectNone("/api/forms/f1");

    first.flush({ form: savedForm(form({ title: "One" })) });
    await flushMicrotasks();
    const second = expectSave(ctrl);
    expect(second.request.body).toMatchObject({ title: "Three", updatedAt: "2026-01-01T00:00:05.000Z" });
    second.flush({ form: savedForm(form({ title: "Three" }), { updatedAt: "2026-01-01T00:00:06.000Z" }) });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(status(fixture)).toBe("Saved");
  });

  it("sends a new block without an id, then sends its server id on the next save", async () => {
    const { fixture, ctrl } = await open(form());
    query(fixture, '[data-testid="add-block"]').click();
    fixture.detectChanges();
    const emailOption = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>('[data-testid="block-menu"] button')).find((b) => b.textContent?.includes("Email"));
    emailOption?.click();
    fixture.detectChanges();
    typeInto(fixture, '[aria-label="Label of block 2"]', "Contact");
    await advance(AUTOSAVE_DELAY_MS);
    const first = expectSave(ctrl);
    const body = first.request.body as { fields: { id?: string; label: string }[] };
    expect(body.fields.map((f) => [f.id, f.label])).toEqual([["a", "Name"], [undefined, "Contact"]]);
    await flushMicrotasks();
    first.flush({
      form: savedForm(
        form({
          fields: [
            { id: "a", type: "SHORT_TEXT", label: "Name", placeholder: null, required: false, options: null, order: 0 },
            { id: "b", type: "EMAIL", label: "Contact", placeholder: null, required: false, options: null, order: 1 },
          ],
        }),
      ),
    });
    await flushMicrotasks();

    typeInto(fixture, "#form-title", "Later");
    await advance(AUTOSAVE_DELAY_MS);
    const second = expectSave(ctrl);
    const next = second.request.body as { fields: { id?: string }[] };
    expect(next.fields.map((f) => f.id)).toEqual(["a", "b"]);
    second.flush({ form: savedForm(form()) });
    await flushMicrotasks();
  });

  it("opens the block menu with a slash, filters it and adds the first match on Enter", async () => {
    const { fixture } = await open(form());
    const input = query<HTMLInputElement>(fixture, "#add-block");
    input.value = "/rat";
    input.dispatchEvent(new Event("input"));
    fixture.detectChanges();
    const options = Array.from(root(fixture).querySelectorAll('[data-testid="block-menu"] button')).map((b) => b.textContent?.trim() ?? "");
    expect(options).toHaveLength(1);
    expect(options[0]).toContain("Rating");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    fixture.detectChanges();
    expect(root(fixture).querySelector('[data-testid="block-1"]')?.textContent).toContain("Rating");
    expect(root(fixture).querySelector('[data-testid="block-menu"]')).toBeNull();
  });

  it("explains why a form cannot be published and stays a draft", async () => {
    const { fixture, ctrl } = await open(form({ fields: [] }));
    query(fixture, '[data-testid="publish"]').click();
    fixture.detectChanges();
    expect(query(fixture, '[data-testid="publish-problems"]').textContent).toContain("Add at least one block.");
    expect(status(fixture)).toBe("Saved");
    ctrl.expectNone("/api/forms/f1");
  });

  it("keeps the publish problems on screen while editing and updates them as they are fixed", async () => {
    const { fixture } = await open(form({ fields: [{ id: "a", type: "SHORT_TEXT", label: "", placeholder: null, required: false, options: null, order: 0 }] }));
    query(fixture, '[data-testid="publish"]').click();
    fixture.detectChanges();
    expect(query(fixture, '[data-testid="publish-problems"]').textContent).toContain("Block 1: add a label.");

    typeInto(fixture, "#form-description", "Typing elsewhere");
    expect(query(fixture, '[data-testid="publish-problems"]').textContent).toContain("Block 1: add a label.");

    typeInto(fixture, '[aria-label="Label of block 1"]', "Name");
    expect(root(fixture).querySelector('[data-testid="publish-problems"]')).toBeNull();
  });

  it("shows a draft with a blank title as not saved, not as something to publish", async () => {
    const { fixture } = await open(form());
    typeInto(fixture, "#form-title", "");
    await advance(AUTOSAVE_DELAY_MS);
    fixture.detectChanges();
    const text = query(fixture, '[data-testid="blocked"]').textContent ?? "";
    expect(text).toContain("This draft is not saved yet.");
    expect(text).not.toContain("to publish");
  });

  it("shows the server reasons when a save is refused with 400", async () => {
    const { fixture, ctrl } = await open(form());
    typeInto(fixture, "#form-title", "Edited");
    await advance(AUTOSAVE_DELAY_MS);
    expectSave(ctrl).flush(
      {
        error: {
          code: "VALIDATION_FAILED",
          details: { fields: [{ path: "fields.0.label", code: "FIELD_REQUIRED" }, { path: "fields.1.options.2", code: "FIELD_DUPLICATE" }] },
        },
      },
      { status: 400, statusText: "Bad Request" },
    );
    await flushMicrotasks();
    fixture.detectChanges();
    const text = query(fixture, '[data-testid="blocked"]').textContent ?? "";
    expect(text).toContain("Block 1: add a label.");
    expect(text).toContain("Block 2: an option is repeated.");
    expect(root(fixture).querySelector('[data-testid="retry"]')).toBeNull();
  });

  it("publishes a valid form with one immediate save", async () => {
    const { fixture, ctrl } = await open(form());
    query(fixture, '[data-testid="publish"]').click();
    await flushMicrotasks();
    fixture.detectChanges();
    const request = expectSave(ctrl);
    expect(request.request.body).toMatchObject({ status: "PUBLISHED" });
    request.flush({ form: savedForm(form({ status: "PUBLISHED" })) });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain("Copy public link");
    expect(query(fixture, '[data-testid="unpublish"]')).toBeTruthy();
  });

  it("shows a form as published only after the server confirmed it", async () => {
    const { fixture, ctrl } = await open(form());
    query(fixture, '[data-testid="publish"]').click();
    await flushMicrotasks();
    fixture.detectChanges();
    const request = expectSave(ctrl);
    expect(root(fixture).textContent).not.toContain("Copy public link");
    request.flush({ error: { code: "INTERNAL_ERROR" } }, { status: 500, statusText: "Server Error" });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(root(fixture).textContent).not.toContain("Copy public link");
    expect(query<HTMLButtonElement>(fixture, '[data-testid="publish"]').disabled).toBe(true);
  });

  it("keeps Unpublish and the link while an unpublish is not confirmed", async () => {
    const { fixture, ctrl } = await open(form({ status: "PUBLISHED" }));
    query(fixture, '[data-testid="unpublish"]').click();
    await flushMicrotasks();
    expectSave(ctrl).error(new ProgressEvent("error"));
    await flushMicrotasks();
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain("Copy public link");
    expect(query<HTMLButtonElement>(fixture, '[data-testid="unpublish"]').disabled).toBe(true);
  });

  it("ignores Publish while the save is in a conflict and keeps the conflict banner and its Reload", async () => {
    const { fixture, ctrl } = await open(form({ fields: [] }));
    typeInto(fixture, "#form-title", "Edit");
    await advance(AUTOSAVE_DELAY_MS);
    expectSave(ctrl).flush({ error: { code: "FORM_CONFLICT" } }, { status: 409, statusText: "Conflict" });
    await flushMicrotasks();
    fixture.detectChanges();

    query(fixture, '[data-testid="publish"]').click();
    fixture.detectChanges();
    expect(query<HTMLButtonElement>(fixture, '[data-testid="publish"]').disabled).toBe(true);
    expect(root(fixture).querySelector('[data-testid="publish-problems"]')).toBeNull();
    expect(query(fixture, '[data-testid="reload"]')).toBeTruthy();
    expect(status(fixture)).toBe("Not saved");
    ctrl.expectNone("/api/forms/f1");
  });

  it("knows when leaving would discard edits that nothing will send", async () => {
    const { fixture, ctrl } = await open(form());
    const page = fixture.componentInstance;
    expect(page.hasStrandedEdits()).toBe(false);
    const prompt = vi.spyOn(window, "confirm");
    prompt.mockReturnValue(false);
    const leave = (): boolean | unknown =>
      TestBed.runInInjectionContext(() => leaveBuilderGuard(page, {} as never, {} as never, {} as never));

    typeInto(fixture, "#form-title", "Edit");
    expect(page.hasStrandedEdits()).toBe(false);
    expect(leave()).toBe(true);

    await advance(AUTOSAVE_DELAY_MS);
    expectSave(ctrl).error(new ProgressEvent("error"));
    await flushMicrotasks();
    expect(page.hasStrandedEdits()).toBe(true);
    expect(leave()).toBe(false);
    expect(prompt).toHaveBeenCalledTimes(1);
    prompt.mockReturnValue(true);
    expect(leave()).toBe(true);
    prompt.mockRestore();
  });

  it("goes back to a draft when the server refuses a publish, so the other edits still save", async () => {
    const { fixture, ctrl } = await open(form());
    query(fixture, '[data-testid="publish"]').click();
    await flushMicrotasks();
    expectSave(ctrl).flush(
      { error: { code: "VALIDATION_FAILED", details: { fields: [{ path: "fields", code: "FORM_TOO_LARGE" }] } } },
      { status: 400, statusText: "Bad Request" },
    );
    await flushMicrotasks();
    fixture.detectChanges();
    expect(query(fixture, '[data-testid="publish-problems"]').textContent).toContain("too large");
    expect(root(fixture).textContent).not.toContain("Copy public link");

    typeInto(fixture, "#form-description", "Still a draft");
    await advance(AUTOSAVE_DELAY_MS);
    const request = expectSave(ctrl);
    expect(request.request.body).toMatchObject({ status: "DRAFT", description: "Still a draft" });
    request.flush({ form: savedForm(form({ description: "Still a draft" })) });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(status(fixture)).toBe("Saved");
  });

  it("asks before leaving when an invalid edit has not reached its autosave yet", async () => {
    const { fixture } = await open(form());
    const page = fixture.componentInstance;
    typeInto(fixture, "#form-description", "Valid change");
    expect(page.hasStrandedEdits()).toBe(false);
    typeInto(fixture, "#form-title", "");
    expect(status(fixture)).toBe("Unsaved changes");
    expect(page.hasStrandedEdits()).toBe(true);
    await advance(AUTOSAVE_DELAY_MS);
    expect(page.hasStrandedEdits()).toBe(true);
  });

  it("protects edits on screen after the form was deleted elsewhere", async () => {
    const { fixture, ctrl } = await open(form());
    typeInto(fixture, "#form-title", "Edit");
    await advance(AUTOSAVE_DELAY_MS);
    expectSave(ctrl).flush({ error: { code: "NOT_FOUND" } }, { status: 404, statusText: "Not Found" });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain("This form no longer exists.");
    expect(fixture.componentInstance.hasStrandedEdits()).toBe(true);
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("warns before the tab closes while a change is unsaved, and not when everything is saved", async () => {
    const { fixture, ctrl } = await open(form());
    const closing = (): Event => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event;
    };
    expect(closing().defaultPrevented).toBe(false);
    typeInto(fixture, "#form-title", "Edit");
    expect(closing().defaultPrevented).toBe(true);
    await advance(AUTOSAVE_DELAY_MS);
    expectSave(ctrl).flush({ form: savedForm(form({ title: "Edit" })) });
    await flushMicrotasks();
    expect(closing().defaultPrevented).toBe(false);
  });

  it("keeps an invalid edit on a published form local, with an explanation, and saves once it is fixed", async () => {
    const { fixture, ctrl } = await open(form({ status: "PUBLISHED" }));
    typeInto(fixture, '[aria-label="Label of block 1"]', "");
    await advance(AUTOSAVE_DELAY_MS);
    ctrl.expectNone("/api/forms/f1");
    await flushMicrotasks();
    fixture.detectChanges();
    expect(query(fixture, '[data-testid="blocked"]').textContent).toContain("Block 1: add a label.");
    expect(query<HTMLInputElement>(fixture, '[aria-label="Label of block 1"]').value).toBe("");

    typeInto(fixture, '[aria-label="Label of block 1"]', "Name again");
    await advance(AUTOSAVE_DELAY_MS);
    const request = expectSave(ctrl);
    expect((request.request.body as { fields: { label: string }[] }).fields[0]?.label).toBe("Name again");
    request.flush({ form: savedForm(form({ status: "PUBLISHED" })) });
    await flushMicrotasks();
  });

  it("hides Unpublish for a canonical form", async () => {
    const { fixture } = await open(form({ status: "PUBLISHED", isCanonical: true }));
    expect(root(fixture).querySelector('[data-testid="unpublish"]')).toBeNull();
    expect(root(fixture).textContent).toContain("Copy public link");
  });

  it("shows a conflict state that keeps the local edits and does not blame another person", async () => {
    const { fixture, ctrl } = await open(form());
    typeInto(fixture, "#form-title", "My edit");
    await advance(AUTOSAVE_DELAY_MS);
    expectSave(ctrl).flush({ error: { code: "FORM_CONFLICT" } }, { status: 409, statusText: "Conflict" });
    await flushMicrotasks();
    fixture.detectChanges();
    const alert = root(fixture).querySelector('[role="alert"]')?.textContent ?? "";
    expect(alert).toContain("Reload");
    expect(alert).not.toMatch(/someone|another person|another user/iu);
    expect(query<HTMLInputElement>(fixture, "#form-title").value).toBe("My edit");

    typeInto(fixture, "#form-title", "More typing");
    await advance(AUTOSAVE_DELAY_MS);
    ctrl.expectNone("/api/forms/f1");

    query(fixture, '[data-testid="reload"]').click();
    ctrl.expectOne("/api/forms/f1").flush({ form: form({ title: "Saved title", updatedAt: "2026-01-01T00:00:09.000Z" }) });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(query<HTMLInputElement>(fixture, "#form-title").value).toBe("Saved title");
    expect(status(fixture)).toBe("Saved");
  });

  describe("when the session ends during autosave", () => {
    const USER = { id: "u1", email: "a@example.com", name: "A" };

    async function expire(): Promise<{ fixture: ComponentFixture<BuilderPage>; ctrl: HttpTestingController; navigate: ReturnType<typeof vi.spyOn> }> {
      const { fixture, ctrl } = await open(form());
      const auth = TestBed.inject(AuthService);
      auth.user.set(USER);
      const navigate = vi.spyOn(TestBed.inject(Router), "navigateByUrl");
      typeInto(fixture, "#form-title", "Unsaved work");
      await advance(AUTOSAVE_DELAY_MS);
      expectSave(ctrl).flush({ error: { code: "UNAUTHENTICATED" } }, { status: 401, statusText: "Unauthorized" });
      await flushMicrotasks();
      fixture.detectChanges();
      return { fixture, ctrl, navigate };
    }

    it("keeps the edits, stays signed in on screen, does not redirect, and stops sending", async () => {
      const { fixture, ctrl, navigate } = await expire();
      expect(status(fixture)).toBe("Not saved");
      expect(query(fixture, '[data-testid="session-expired"]').textContent).toContain("Your session has ended");
      expect(query<HTMLInputElement>(fixture, "#form-title").value).toBe("Unsaved work");
      expect(TestBed.inject(AuthService).user()).toEqual(USER);
      expect(navigate).not.toHaveBeenCalled();
      expect(query<HTMLButtonElement>(fixture, '[data-testid="publish"]').disabled).toBe(true);

      typeInto(fixture, "#form-title", "Typed after the session ended");
      await advance(AUTOSAVE_DELAY_MS);
      ctrl.expectNone("/api/forms/f1");
      expect(query<HTMLInputElement>(fixture, "#form-title").value).toBe("Typed after the session ended");
    });

    it("asks before leaving, because the edits would be lost", async () => {
      const { fixture } = await expire();
      expect(fixture.componentInstance.hasStrandedEdits()).toBe(true);
    });

    it("checks the session on Try again, says so while still signed out, and sends nothing", async () => {
      const { fixture, ctrl } = await expire();
      query(fixture, '[data-testid="recheck-session"]').click();
      ctrl.expectOne("/api/auth/me").flush({ error: { code: "UNAUTHENTICATED" } }, { status: 401, statusText: "Unauthorized" });
      await flushMicrotasks();
      fixture.detectChanges();
      expect(query(fixture, '[data-testid="session-note"]').textContent).toContain("You are still signed out.");
      expect(status(fixture)).toBe("Not saved");
      ctrl.expectNone("/api/forms/f1");
      expect(query<HTMLInputElement>(fixture, "#form-title").value).toBe("Unsaved work");
    });

    it("says when the server cannot be reached and keeps waiting", async () => {
      const { fixture, ctrl } = await expire();
      query(fixture, '[data-testid="recheck-session"]').click();
      ctrl.expectOne("/api/auth/me").error(new ProgressEvent("error"));
      await flushMicrotasks();
      fixture.detectChanges();
      expect(query(fixture, '[data-testid="session-note"]').textContent).toContain("Cannot reach the server");
      ctrl.expectNone("/api/forms/f1");
    });

    it("does not save when a different account is signed in now, and keeps the edits", async () => {
      const { fixture, ctrl } = await expire();
      query(fixture, '[data-testid="recheck-session"]').click();
      ctrl.expectOne("/api/auth/me").flush({ user: { id: "u2", email: "b@example.com", name: "B" } });
      await flushMicrotasks();
      fixture.detectChanges();
      expect(query(fixture, '[data-testid="session-note"]').textContent).toContain("A different account is signed in now");
      expect(status(fixture)).toBe("Not saved");
      expect(query(fixture, '[data-testid="session-expired"]')).toBeTruthy();
      expect(query<HTMLInputElement>(fixture, "#form-title").value).toBe("Unsaved work");
      ctrl.expectNone("/api/forms/f1");
    });

    it("sends nothing when the page was left while the session check was still out", async () => {
      const { fixture, ctrl } = await expire();
      query(fixture, '[data-testid="recheck-session"]').click();
      const check = ctrl.expectOne("/api/auth/me");
      // The leave guard asked, the user chose Leave anyway, and the page was destroyed.
      fixture.destroy();
      check.flush({ user: USER });
      await flushMicrotasks();
      ctrl.expectNone("/api/forms/f1");
    });

    it("saves the kept edits once the session works again, and the redirect stays off", async () => {
      const { fixture, ctrl, navigate } = await expire();
      query(fixture, '[data-testid="recheck-session"]').click();
      ctrl.expectOne("/api/auth/me").flush({ user: USER });
      await flushMicrotasks();
      const request = expectSave(ctrl);
      expect((request.request.body as { title: string }).title).toBe("Unsaved work");
      request.flush({ form: savedForm(form({ title: "Unsaved work" })) });
      await flushMicrotasks();
      fixture.detectChanges();
      expect(status(fixture)).toBe("Saved");
      expect(root(fixture).querySelector('[data-testid="session-expired"]')).toBeNull();
      expect(navigate).not.toHaveBeenCalled();
    });

    it("still signs the user out and redirects for a 401 on any other request", async () => {
      const { ctrl } = await open(form());
      const auth = TestBed.inject(AuthService);
      auth.user.set(USER);
      const navigate = vi.spyOn(TestBed.inject(Router), "navigateByUrl");
      void TestBed.inject(HttpClient)
        .get("/api/forms")
        .subscribe({ error: () => undefined });
      ctrl.expectOne("/api/forms").flush({ error: { code: "UNAUTHENTICATED" } }, { status: 401, statusText: "Unauthorized" });
      expect(auth.user()).toBeNull();
      expect(navigate).toHaveBeenCalledWith("/login");
    });
  });

  it("explains a 413 and tries again after the next edit", async () => {
    const { fixture, ctrl } = await open(form());
    typeInto(fixture, "#form-title", "Big");
    await advance(AUTOSAVE_DELAY_MS);
    expectSave(ctrl).flush({ error: { code: "PAYLOAD_TOO_LARGE" } }, { status: 413, statusText: "Payload Too Large" });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain("This form is too large to save.");

    typeInto(fixture, "#form-title", "Smaller");
    await advance(AUTOSAVE_DELAY_MS);
    const retry = expectSave(ctrl);
    retry.flush({ form: savedForm(form({ title: "Smaller" })) });
    await flushMicrotasks();
  });

  it("shows an error with a retry after a network failure and keeps the edits", async () => {
    const { fixture, ctrl } = await open(form());
    typeInto(fixture, "#form-title", "Offline edit");
    await advance(AUTOSAVE_DELAY_MS);
    expectSave(ctrl).error(new ProgressEvent("error"));
    await flushMicrotasks();
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain("Cannot reach the server");
    expect(query<HTMLInputElement>(fixture, "#form-title").value).toBe("Offline edit");

    query(fixture, '[data-testid="retry"]').click();
    await flushMicrotasks();
    const request = expectSave(ctrl);
    expect((request.request.body as { title: string }).title).toBe("Offline edit");
    request.flush({ form: savedForm(form({ title: "Offline edit" })) });
    await flushMicrotasks();
    fixture.detectChanges();
    expect(status(fixture)).toBe("Saved");
  });

  it("does not save a blank title", async () => {
    const { fixture, ctrl } = await open(form());
    typeInto(fixture, "#form-title", "   ");
    await advance(AUTOSAVE_DELAY_MS);
    ctrl.expectNone("/api/forms/f1");
    await flushMicrotasks();
    fixture.detectChanges();
    expect(query(fixture, '[data-testid="blocked"]').textContent).toContain("Add a title.");
  });

  it("previews the form without sending anything", async () => {
    const { fixture, ctrl } = await open(form());
    const preview = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>("header button")).find((b) => b.textContent?.includes("Preview"));
    preview?.click();
    fixture.detectChanges();
    expect(root(fixture).textContent).toContain("Preview. Nothing is sent from here.");
    expect(query<HTMLButtonElement>(fixture, "button[type=submit]").disabled).toBe(true);
    ctrl.expectNone("/api/forms/f1");
  });
});
