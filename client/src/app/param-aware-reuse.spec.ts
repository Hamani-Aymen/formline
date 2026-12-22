import { Component, inject } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { ActivatedRoute, RouteReuseStrategy, provideRouter, Router } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { describe, expect, it } from "vitest";
import { ParamAwareReuseStrategy } from "./param-aware-reuse";

const created: string[] = [];

@Component({ selector: "app-probe", template: "{{ id }}" })
class Probe {
  protected readonly id = inject(ActivatedRoute).snapshot.paramMap.get("id") ?? "";

  constructor() {
    created.push(this.id);
  }
}

async function visit(strategy: boolean, urls: string[]): Promise<void> {
  created.length = 0;
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: "forms/:id/edit", component: Probe }]),
      ...(strategy ? [{ provide: RouteReuseStrategy, useClass: ParamAwareReuseStrategy }] : []),
    ],
  });
  const harness = await RouterTestingHarness.create();
  for (const url of urls) {
    await harness.navigateByUrl(url);
  }
  expect(TestBed.inject(Router).url).toBe(urls[urls.length - 1]);
}

describe("ParamAwareReuseStrategy", () => {
  it("builds a new component when only the route parameter changes", async () => {
    await visit(true, ["/forms/a/edit", "/forms/b/edit"]);
    expect(created).toEqual(["a", "b"]);
  });

  it("keeps the component for the same parameter value", async () => {
    await visit(true, ["/forms/a/edit", "/forms/a/edit?x=1"]);
    expect(created).toEqual(["a"]);
  });

  it("documents the default: Angular alone would keep the component and its stale id", async () => {
    await visit(false, ["/forms/a/edit", "/forms/b/edit"]);
    expect(created).toEqual(["a"]);
  });
});
