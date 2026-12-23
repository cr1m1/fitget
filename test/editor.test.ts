// The designer's editing rules, without a browser.
import { describe, expect, test } from "vitest";
import { addBlock, commit, findBlocks, duplicateBlock, moveBlock, redo, removeBlock, resizeBlock, resizeWidget, room, setOption, sizeFor, startHistory, undo } from "../src/engine/editor";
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
  test("a widget without room grows to the next size that has some, and says so", () => {
    const full = withItems([{ block: "today", x: 0, y: 0, w: 2, h: 2 }], "small");
    const edit = addBlock(full, "number", null);
    expect(edit.design?.size).toBe("medium");
    expect(edit.design?.items).toHaveLength(2);
    expect(edit.message).toBe("Number needs more room, so your widget is now Medium.");
    expect(sizeFor(full, "table")).toBe("large");
    expect(addBlock(empty("small"), "table", null).design).toMatchObject({ size: "medium", items: [{ w: 4, h: 2 }] });
  });
  test("a full large widget says why nothing was added", () => {
    const full = withItems([{ block: "table", x: 0, y: 0, w: 4, h: 4 }]);
    expect(sizeFor(full, "number")).toBeNull();
    expect(addBlock(full, "number", null)).toEqual({ message: "This widget is full. Remove or shrink a block to make room." });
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
  test("a smaller widget moves and shrinks blocks to keep them", () => {
    const moved = resizeWidget(withItems([{ block: "sleep", x: 0, y: 2, w: 2, h: 2 }, { block: "number", x: 0, y: 0, w: 1, h: 1 }]), "medium");
    expect(moved.design?.items).toHaveLength(2);
    expect(moved.message).toBeUndefined();
    const shrunk = resizeWidget(withItems([{ block: "sleep", x: 0, y: 0, w: 4, h: 2 }], "medium"), "small");
    expect(shrunk.design?.items).toEqual([{ block: "sleep", x: 0, y: 0, w: 2, h: 2 }]);
  });
  test("a smaller widget leaves out what fits nowhere and says how many", () => {
    const edit = resizeWidget(withItems([{ block: "sleep", x: 0, y: 0, w: 2, h: 2 }, { block: "table", x: 0, y: 2, w: 4, h: 2 }]), "small");
    expect(edit.design?.items).toHaveLength(1);
    expect(edit.message).toBe("Removed 1 block that doesn't fit in a small widget.");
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

describe("finding blocks", () => {
  test("a topic lists its own blocks, then charts already set to one of its metrics", () => {
    const found = findBlocks("Sleep");
    expect(found[0]).toMatchObject({ block: "sleep", group: "Sleep" });
    expect(found.find((f) => f.block === "bars")).toMatchObject({ options: { metric: "sleep" } });
    expect(found.some((f) => f.block === "macros")).toBe(false);
  });
  test("a chart whose default already belongs to the topic keeps it", () => {
    expect(findBlocks("Body").find((f) => f.block === "trend")).not.toHaveProperty("options");
  });
  test("words match metrics, so water finds charts that show water", () => {
    expect(findBlocks("All", "water").find((f) => f.block === "goal")?.options).toEqual({ metric: "water" });
    expect(findBlocks("All", "vo2").length).toBeGreaterThan(0);
    expect(findBlocks("All", "zzzz")).toEqual([]);
  });
  test("every block is under All, and adds to an empty widget as found", () => {
    for (const { block, options } of findBlocks("All")) expect(addBlock(empty(), block, null, options).design?.items).toHaveLength(1);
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
