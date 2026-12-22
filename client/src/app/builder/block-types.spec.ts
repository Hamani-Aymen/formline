import { describe, expect, it } from "vitest";
import { FIELD_TYPES } from "../forms/form-types";
import { BLOCK_TYPES, blockLabel, filterBlockTypes } from "./block-types";

describe("BLOCK_TYPES", () => {
  it("has one entry for each of the nine field types", () => {
    expect(BLOCK_TYPES.map((block) => block.type)).toEqual([...FIELD_TYPES]);
  });
});

describe("filterBlockTypes", () => {
  it("lists every block for an empty query", () => {
    expect(filterBlockTypes("")).toHaveLength(9);
    expect(filterBlockTypes("   ")).toHaveLength(9);
  });

  it("matches the label, case-insensitively", () => {
    expect(filterBlockTypes("EMA").map((block) => block.type)).toEqual(["EMAIL"]);
    expect(filterBlockTypes("check").map((block) => block.type)).toEqual(["CHECKBOXES"]);
  });

  it("matches a keyword and the hint", () => {
    expect(filterBlockTypes("stars").map((block) => block.type)).toEqual(["RATING"]);
    expect(filterBlockTypes("1 to 5").map((block) => block.type)).toEqual(["RATING"]);
  });

  it("returns nothing when nothing matches", () => {
    expect(filterBlockTypes("zzz")).toEqual([]);
  });
});

describe("blockLabel", () => {
  it("names a type", () => {
    expect(blockLabel("MULTIPLE_CHOICE")).toBe("Multiple choice");
  });
});
