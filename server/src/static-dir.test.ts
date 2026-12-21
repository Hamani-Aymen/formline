import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { requireBuiltClient } from "./static-dir.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "formline-client-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("requireBuiltClient", () => {
  it("returns the directory when index.html exists", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "index.html"), "<!doctype html>");
    expect(requireBuiltClient(dir)).toBe(dir);
  });

  it("stops startup when index.html is missing", () => {
    expect(() => requireBuiltClient(tempDir())).toThrow("Client build not found");
  });

  it("stops startup when the directory itself is missing", () => {
    expect(() => requireBuiltClient(join(tempDir(), "does-not-exist"))).toThrow("Client build not found");
  });
});
