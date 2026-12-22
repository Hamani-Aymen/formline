import { describe, expect, it } from "vitest";
import { packBySize } from "./batching.js";

const rows = (sizes: number[]): { id: string; size: number }[] => sizes.map((size, index) => ({ id: `r${index}`, size }));
const ids = (groups: { id: string }[][]): string[][] => groups.map((group) => group.map((row) => row.id));

describe("packBySize", () => {
  it("keeps every group within the byte budget and the row cap, in order", () => {
    expect(ids(packBySize(rows([4, 4, 4, 4, 4]), 10, 100))).toEqual([["r0", "r1"], ["r2", "r3"], ["r4"]]);
    expect(ids(packBySize(rows([1, 1, 1, 1, 1]), 100, 2))).toEqual([["r0", "r1"], ["r2", "r3"], ["r4"]]);
  });

  it("allows a group to hit the budget exactly", () => {
    expect(ids(packBySize(rows([5, 5, 5]), 10, 100))).toEqual([["r0", "r1"], ["r2"]]);
  });

  it("gives a row larger than the budget a group of its own, never an empty group", () => {
    expect(ids(packBySize(rows([1, 50, 1, 1]), 10, 100))).toEqual([["r0"], ["r1"], ["r2", "r3"]]);
    expect(ids(packBySize(rows([50, 50]), 10, 100))).toEqual([["r0"], ["r1"]]);
  });

  it("returns nothing for no rows", () => {
    expect(packBySize([], 10, 10)).toEqual([]);
  });
});
