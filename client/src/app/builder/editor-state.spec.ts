import { describe, expect, it } from "vitest";
import type { Form } from "../forms/form-types";
import {
  addField,
  duplicateField,
  fromForm,
  mergeSaved,
  moveField,
  patchField,
  removeField,
  toUpdateBody,
  type EditorState,
} from "./editor-state";

const FORM: Form = {
  id: "f1",
  title: "Survey",
  description: null,
  status: "DRAFT",
  thankYouMessage: "Thanks",
  slug: "survey",
  isCanonical: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  fields: [
    { id: "b", type: "DROPDOWN", label: "Pick", placeholder: null, required: true, options: ["x", "y"], order: 1 },
    { id: "a", type: "SHORT_TEXT", label: "Name", placeholder: "Ada", required: false, options: null, order: 0 },
  ],
};

function state(): EditorState {
  return fromForm(FORM);
}

describe("fromForm", () => {
  it("orders fields, uses server ids as keys and turns nulls into empty text", () => {
    const loaded = state();
    expect(loaded.fields.map((field) => [field.key, field.id, field.label])).toEqual([
      ["a", "a", "Name"],
      ["b", "b", "Pick"],
    ]);
    expect(loaded.description).toBe("");
    expect(loaded.fields[1]?.options).toEqual(["x", "y"]);
    expect(loaded.fields[0]?.options).toEqual([]);
  });
});

describe("block operations", () => {
  it("adds a block at the end or at an index, with a choice block starting with one empty option", () => {
    const withText = addField(state(), "EMAIL");
    expect(withText.fields.map((field) => field.type)).toEqual(["SHORT_TEXT", "DROPDOWN", "EMAIL"]);
    expect(withText.fields[2]?.id).toBeNull();
    const first = addField(state(), "CHECKBOXES", 0);
    expect(first.fields[0]?.type).toBe("CHECKBOXES");
    expect(first.fields[0]?.options).toEqual([""]);
    expect(addField(state(), "RATING", 99).fields[2]?.type).toBe("RATING");
  });

  it("removes and moves blocks, ignoring moves past either end", () => {
    expect(removeField(state(), "a").fields.map((field) => field.key)).toEqual(["b"]);
    expect(moveField(state(), "a", 1).fields.map((field) => field.key)).toEqual(["b", "a"]);
    expect(moveField(state(), "b", -1).fields.map((field) => field.key)).toEqual(["b", "a"]);
    const unchanged = state();
    expect(moveField(unchanged, "a", -1)).toBe(unchanged);
    expect(moveField(unchanged, "b", 1)).toBe(unchanged);
    expect(moveField(unchanged, "missing", 1)).toBe(unchanged);
  });

  it("duplicates a block right after the original as a new block without a server id", () => {
    const next = duplicateField(state(), "b");
    expect(next.fields).toHaveLength(3);
    const copy = next.fields[2];
    expect(copy?.id).toBeNull();
    expect(copy?.key).not.toBe("b");
    expect(copy?.label).toBe("Pick");
    expect(copy?.options).toEqual(["x", "y"]);
    expect(copy?.options).not.toBe(next.fields[1]?.options);
  });

  it("patches one block and leaves the others untouched", () => {
    const before = state();
    const after = patchField(before, "a", { label: "Full name", required: true });
    expect(after.fields[0]).toMatchObject({ label: "Full name", required: true });
    expect(after.fields[1]).toBe(before.fields[1]);
  });
});

describe("toUpdateBody", () => {
  it("omits the id of a new block, nulls blank text and keeps options only on choice blocks", () => {
    let current = addField(state(), "HEADING");
    current = patchField(current, current.fields[2]?.key ?? "", { label: "Part two", required: true, placeholder: "ignored" });
    const body = toUpdateBody(current);
    expect(body.description).toBeNull();
    expect(body.fields[0]).toEqual({ id: "a", type: "SHORT_TEXT", label: "Name", placeholder: "Ada", required: false, options: null });
    expect(body.fields[1]).toEqual({ id: "b", type: "DROPDOWN", label: "Pick", placeholder: null, required: true, options: ["x", "y"] });
    expect(body.fields[2]).toEqual({ type: "HEADING", label: "Part two", placeholder: null, required: false, options: null });
    expect("id" in (body.fields[2] ?? {})).toBe(false);
    expect(body.updatedAt).toBe(FORM.updatedAt);
  });

  it("sends a whitespace placeholder as null", () => {
    const body = toUpdateBody(patchField(state(), "a", { placeholder: "   " }));
    expect(body.fields[0]?.placeholder).toBeNull();
  });
});

describe("mergeSaved", () => {
  it("takes the server revision and the ids of new blocks and keeps what was typed since", () => {
    let sent = addField(state(), "SHORT_TEXT");
    const newKey = sent.fields[2]?.key ?? "";
    const sentKeys = sent.fields.map((field) => field.key);

    // The user keeps typing while the save is in flight.
    sent = patchField(sent, newKey, { label: "Typed during the save" });
    sent = patchField(sent, "a", { label: "Edited during the save" });

    const saved: Form = {
      ...FORM,
      updatedAt: "2026-01-01T00:00:05.000Z",
      fields: [
        { ...(FORM.fields[1] as Form["fields"][number]), order: 0 },
        { ...(FORM.fields[0] as Form["fields"][number]), order: 1 },
        { id: "server-new", type: "SHORT_TEXT", label: "", placeholder: null, required: false, options: null, order: 2 },
      ],
    };
    const merged = mergeSaved(sent, sentKeys, saved);
    expect(merged.updatedAt).toBe("2026-01-01T00:00:05.000Z");
    expect(merged.fields[2]).toMatchObject({ key: newKey, id: "server-new", label: "Typed during the save" });
    expect(merged.fields[0]?.label).toBe("Edited during the save");
  });

  it("ignores a block that was deleted while the save was in flight", () => {
    const sent = addField(state(), "SHORT_TEXT");
    const newKey = sent.fields[2]?.key ?? "";
    const sentKeys = sent.fields.map((field) => field.key);
    const afterDelete = removeField(sent, newKey);
    const saved: Form = {
      ...FORM,
      fields: [
        { ...(FORM.fields[1] as Form["fields"][number]), order: 0 },
        { ...(FORM.fields[0] as Form["fields"][number]), order: 1 },
        { id: "server-new", type: "SHORT_TEXT", label: "", placeholder: null, required: false, options: null, order: 2 },
      ],
    };
    const merged = mergeSaved(afterDelete, sentKeys, saved);
    expect(merged.fields.map((field) => field.key)).toEqual(["a", "b"]);
  });

  it("follows a reorder made during the save by key, not by position", () => {
    const sent = addField(state(), "SHORT_TEXT");
    const newKey = sent.fields[2]?.key ?? "";
    const sentKeys = sent.fields.map((field) => field.key);
    const reordered = moveField(sent, newKey, -1);
    const saved: Form = {
      ...FORM,
      fields: [
        { ...(FORM.fields[1] as Form["fields"][number]), order: 0 },
        { ...(FORM.fields[0] as Form["fields"][number]), order: 1 },
        { id: "server-new", type: "SHORT_TEXT", label: "", placeholder: null, required: false, options: null, order: 2 },
      ],
    };
    const merged = mergeSaved(reordered, sentKeys, saved);
    expect(merged.fields.map((field) => [field.key, field.id])).toEqual([
      ["a", "a"],
      [newKey, "server-new"],
      ["b", "b"],
    ]);
  });

  it("does not change an id the block already has", () => {
    const loaded = state();
    const merged = mergeSaved(loaded, ["a", "b"], { ...FORM, fields: [...FORM.fields].reverse() });
    expect(merged.fields.map((field) => field.id)).toEqual(["a", "b"]);
  });
});
