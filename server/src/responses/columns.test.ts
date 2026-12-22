import { describe, expect, it } from "vitest";
import type { SnapshotField } from "../field-snapshot.js";
import { buildColumns, buildRow, type StoredSubmission } from "./columns.js";

describe("buildColumns", () => {
  it("lists current fields in order, then historical-only pairs in first-seen order", () => {
    const columns = buildColumns(
      [
        { id: "a", type: "SHORT_TEXT", label: "Name" },
        { id: "b", type: "EMAIL", label: "Email" },
      ],
      [
        { fieldId: "z", label: "Old question", type: "SHORT_TEXT" },
        { fieldId: "a", label: "Name", type: "SHORT_TEXT" },
        { fieldId: "y", label: "Older question", type: "NUMBER" },
      ],
    );
    expect(columns.map((column) => column.header)).toEqual(["Name", "Email", "Old question", "Older question"]);
  });

  it("makes a renamed field a second column", () => {
    const columns = buildColumns(
      [{ id: "a", type: "SHORT_TEXT", label: "Full name" }],
      [{ fieldId: "a", label: "Name", type: "SHORT_TEXT" }],
    );
    expect(columns.map((column) => [column.fieldId, column.snapshotLabel])).toEqual([
      ["a", "Full name"],
      ["a", "Name"],
    ]);
  });

  it("excludes headings", () => {
    const columns = buildColumns(
      [{ id: "h", type: "HEADING", label: "Section" }],
      [{ fieldId: "h2", label: "Old heading", type: "HEADING" }],
    );
    expect(columns).toEqual([]);
  });

  it("suffixes a header that repeats", () => {
    const columns = buildColumns(
      [
        { id: "a", type: "SHORT_TEXT", label: "Name" },
        { id: "b", type: "SHORT_TEXT", label: "Name" },
        { id: "c", type: "SHORT_TEXT", label: "Name" },
      ],
      [],
    );
    expect(columns.map((column) => column.header)).toEqual(["Name", "Name (2)", "Name (3)"]);
  });

  it("never produces the same header twice, even when a real label looks like a suffixed one", () => {
    const columns = buildColumns(
      [
        { id: "a", type: "SHORT_TEXT", label: "Name" },
        { id: "b", type: "SHORT_TEXT", label: "Name" },
        { id: "c", type: "SHORT_TEXT", label: "Name (2)" },
        { id: "d", type: "SHORT_TEXT", label: "Name" },
      ],
      [],
    );
    const headers = columns.map((column) => column.header);
    expect(headers).toEqual(["Name", "Name (3)", "Name (2)", "Name (4)"]);
    expect(new Set(headers).size).toBe(headers.length);
  });

  it("avoids a header the writer adds itself", () => {
    const columns = buildColumns(
      [
        { id: "a", type: "SHORT_TEXT", label: "Submitted at" },
        { id: "b", type: "SHORT_TEXT", label: "Submitted at" },
      ],
      [],
      ["Submitted at"],
    );
    expect(columns.map((column) => column.header)).toEqual(["Submitted at (2)", "Submitted at (3)"]);
  });
});

function snapshot(id: string, label: string): SnapshotField {
  return { id, type: "SHORT_TEXT", label, placeholder: null, required: false, options: null, order: 0 };
}

describe("buildRow", () => {
  const columns = buildColumns(
    [{ id: "a", type: "SHORT_TEXT", label: "Full name" }],
    [{ fieldId: "a", label: "Name", type: "SHORT_TEXT" }],
  );

  it("fills a cell only when the submission was made under that exact (fieldId, label)", () => {
    const old: StoredSubmission = { id: "1", submittedAt: new Date(0), answers: { a: "Ada" }, snapshot: [snapshot("a", "Name")] };
    const fresh: StoredSubmission = { id: "2", submittedAt: new Date(1), answers: { a: "Bo" }, snapshot: [snapshot("a", "Full name")] };
    expect(buildRow(columns, old).values).toEqual([null, "Ada"]);
    expect(buildRow(columns, fresh).values).toEqual(["Bo", null]);
  });

  it("keeps an older text answer in its own column after the field became a NUMBER with the same label", () => {
    const typed = buildColumns(
      [{ id: "a", type: "NUMBER", label: "Age" }],
      [{ fieldId: "a", label: "Age", type: "SHORT_TEXT" }],
    );
    expect(typed.map((column) => [column.fieldId, column.snapshotLabel, column.type, column.header])).toEqual([
      ["a", "Age", "NUMBER", "Age"],
      ["a", "Age", "SHORT_TEXT", "Age (2)"],
    ]);
    const old: StoredSubmission = { id: "1", submittedAt: new Date(0), answers: { a: "forty" }, snapshot: [snapshot("a", "Age")] };
    const fresh: StoredSubmission = {
      id: "2",
      submittedAt: new Date(1),
      answers: { a: 41 },
      snapshot: [{ ...snapshot("a", "Age"), type: "NUMBER" }],
    };
    expect(buildRow(typed, old).values).toEqual([null, "forty"]);
    expect(buildRow(typed, fresh).values).toEqual([41, null]);
  });

  it("leaves a missing answer empty", () => {
    const none: StoredSubmission = { id: "3", submittedAt: new Date(2), answers: {}, snapshot: [snapshot("a", "Full name")] };
    expect(buildRow(columns, none).values).toEqual([null, null]);
  });
});
