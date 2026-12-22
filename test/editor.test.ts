// The designer's editing rules, without a browser.
import { describe, expect, test } from "vitest";
import { addBlock, commit, duplicateBlock, moveBlock, redo, removeBlock, resizeBlock, resizeWidget, room, setOption, startHistory, undo } from "../src/engine/editor";
import type { Design } from "../src/engine/designs";

const empty = (size: Design["size"] = "large"): Design => ({ name: "t", size, theme: "auto", items: [] });
const withItems = (items: Design["items"], size: Design["size"] = "large"): Design => ({ ...empty(size), items });

describe("adding blocks", () => {
  test("a block goes in at 2×2 when it can, in the first free place", () => {
    const edit = addBlock(empty(), "sleep", null);
    expect(edit.design?.items).toEqual([{ block: "sleep", x: 0, y: 0, w: 2, h: 2 }]);
    expect(edit.design && "selected" in edit ? edit.selected : null).toBe(0);
  });
  test("a picked cell wins over the first free place", () => {
    expect(addBlock(empty(), "number", { x: 3, y: 3 }).design?.items[0]).toMatchObject({ x: 3, y: 3, w: 1, h: 1 });
  });
  test("a full widget says why nothing was added", () => {
    const full = withItems([{ block: "today", x: 0, y: 0, w: 2, h: 2 }], "small");
    expect(addBlock(full, "number", null)).toEqual({ message: "No room. Remove a block or pick a larger widget." });
  });
  test("options from a search travel with the new block", () => {
    expect(addBlock(empty(), "number", null, { metric: "steps" }).design?.items[0]?.options).toEqual({ metric: "steps" });
  });
});

describe("moving and resizing", () => {
  const two = withItems([{ block: "number", x: 0, y: 0, w: 1, h: 1 }, { block: "number", x: 1, y: 0, w: 1, h: 1, options: { metric: "steps" } }]);
  test("moving onto a block of the same size swaps them", () => {
    const items = moveBlock(two, 0, 1, 0).design?.items;
    expect(items?.[0]).toMatchObject({ x: 1, y: 0 });
    expect(items?.[1]).toMatchObject({ x: 0, y: 0 });
  });
  test("moving off the grid is refused", () => {
    expect(moveBlock(two, 0, -1, 0)).toEqual({ message: "That spot is taken." });
  });
  test("resizing finds the nearest place with room", () => {
    expect(resizeBlock(two, 0, 2, 2).design?.items[0]).toMatchObject({ w: 2, h: 2 });
    expect(room(two, 4, 4)).toBeNull();
  });
  test("duplicating puts the copy next to the original", () => {
    expect(duplicateBlock(two, 1).design?.items[2]).toMatchObject({ block: "number", options: { metric: "steps" }, w: 1, h: 1 });
  });
  test("a smaller widget drops what doesn't fit and says how many", () => {
    const edit = resizeWidget(withItems([{ block: "sleep", x: 0, y: 2, w: 2, h: 2 }, { block: "number", x: 0, y: 0, w: 1, h: 1 }]), "medium");
    expect(edit.design?.items).toHaveLength(1);
    expect(edit.message).toBe("1 block didn't fit. Undo brings it back.");
  });
  test("removing a block clears the selection", () => {
    expect(removeBlock(two, 0)).toMatchObject({ selected: null, design: { items: [{ options: { metric: "steps" } }] } });
  });
});

describe("options", () => {
  const one = withItems([{ block: "goal", x: 0, y: 0, w: 2, h: 1, options: { metric: "steps", goal: 9000 } }]);
  test("choosing the default removes the option", () => {
    expect(setOption(one, 0, "goal", 8000, 8000).design?.items[0]?.options).toEqual({ metric: "steps" });
  });
  test("a new metric drops the old metric's goal", () => {
    expect(setOption(one, 0, "metric", "zone", "steps").design?.items[0]?.options).toEqual({ metric: "zone" });
  });
  test("removing the last option removes options altogether", () => {
    const edited = setOption(withItems([{ block: "number", x: 0, y: 0, w: 1, h: 1, options: { metric: "steps" } }]), 0, "metric", "hrv", "hrv");
    expect(edited.design?.items[0]).not.toHaveProperty("options");
  });
});

test("undo and redo walk through whole designs, and an unchanged design isn't a step", () => {
  const a = empty();
  const b = withItems([{ block: "sleep", x: 0, y: 0, w: 2, h: 2 }]);
  let h = commit(startHistory(a), b);
  expect(commit(h, structuredClone(b))).toBe(h);
  h = undo(h);
  expect(h.present).toEqual(a);
  expect(redo(h).present).toEqual(b);
  expect(undo(undo(h))).toBe(undo(h));
});
