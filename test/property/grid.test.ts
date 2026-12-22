// Property tests for the grid rules: random layouts, random dates and random values.
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { beforeAll, expect, test } from "vitest";
import { BLOCKS } from "../../src/engine/blocks";
import { addDays } from "../../src/engine/dates";
import { type Cut, type Design, type Item, type SizeName, areaSize, checkDesign, drawDesign, GAP, packDesign, SIZES, split, unpackDesign } from "../../src/engine/designs";
import { format } from "../../src/engine/format";
import { setHost } from "../../src/engine/host";
import { HealthData, METRICS } from "../../src/engine/metrics";
import { fakeHost, FIXED_NOW } from "../fake-host";

type Shim = (options: Record<string, unknown>) => { globals: Record<string, unknown> };
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
/* eslint-disable @typescript-eslint/no-implied-eval -- the designer's stand-ins are classic scripts */
const createScriptable = (new Function(`${read("../../designer/shim.js")}; return createScriptable;`) as () => Shim)();
const sampleHistory = (new Function(`${read("../../designer/sample.js")}; return sampleHistory;`) as () => (today: string) => ConstructorParameters<typeof HealthData>[0])();
/* eslint-enable @typescript-eslint/no-implied-eval */

beforeAll(() => {
  Object.assign(globalThis, createScriptable({}).globals);
  setHost(fakeHost());
});

const blocksOfSize = (w: number, h: number) => Object.keys(BLOCKS).filter((id) => BLOCKS[id]?.sizes.some(([bw, bh]) => bw === w && bh === h));

/** Cuts the grid like a guillotine, using `entropy` for every choice, and puts a fitting block in some parts. */
function layout(size: SizeName, entropy: number[]): Item[] {
  let i = 0;
  const next = (n: number) => (entropy[i++ % entropy.length] ?? 0) % n;
  const items: Item[] = [];
  const cut = (x: number, y: number, w: number, h: number) => {
    const choice = next(4);
    if ((choice === 0 || w === 1) && h > 1 && next(3) !== 0) {
      const at = 1 + next(h - 1);
      cut(x, y, w, at); cut(x, y + at, w, h - at);
    } else if (w > 1 && choice !== 3 && next(3) !== 0) {
      const at = 1 + next(w - 1);
      cut(x, y, at, h); cut(x + at, y, w - at, h);
    } else {
      const fits = blocksOfSize(w, h);
      if (fits.length && next(5) !== 0) items.push({ block: fits[next(fits.length)] ?? "number", x, y, w, h });
    }
  };
  const { cols, rows } = SIZES[size];
  cut(0, 0, cols, rows);
  return items;
}

const sizeArb = fc.constantFrom<SizeName>("small", "medium", "large");
const designArb = fc.record({ size: sizeArb, entropy: fc.array(fc.nat(), { minLength: 1, maxLength: 64 }) })
  .map(({ size, entropy }): Design => ({ name: "Random", size, theme: "auto", items: layout(size, entropy) }));

const leaves = (cut: Cut): Cut[] => (cut.parts ? cut.parts.flatMap(leaves) : [cut]);

test("every guillotine layout is valid, and split() finds each block exactly once", async () => {
  await fc.assert(fc.property(designArb, (design) => {
    expect(() => checkDesign(design)).not.toThrow();
    const { cols, rows } = SIZES[design.size];
    const parts = leaves(split(design.items, { x: 0, y: 0, w: cols, h: rows }));
    expect(parts.flatMap((p) => (p.item ? [p.item] : []))).toHaveLength(design.items.length);
    for (const item of design.items) expect(parts.filter((p) => p.item === item)).toHaveLength(1);
    // The parts tile the grid: their areas add up and no cell is covered twice.
    const cells = new Set(parts.flatMap(({ area }) => Array.from({ length: area.w * area.h }, (_, k) => `${area.x + (k % area.w)},${area.y + Math.floor(k / area.w)}`)));
    expect(cells.size).toBe(cols * rows);
    expect(parts.reduce((sum, { area }) => sum + area.w * area.h, 0)).toBe(cols * rows);
  }));
});

test("a block moved onto another, or off the grid, is turned away", async () => {
  await fc.assert(fc.property(designArb, fc.nat(), fc.integer({ min: -2, max: 5 }), fc.integer({ min: -2, max: 5 }), (design, pick, dx, dy) => {
    fc.pre(design.items.length > 0);
    const moved = structuredClone(design);
    const item = moved.items[pick % moved.items.length];
    if (!item) return;
    item.x += dx; item.y += dy;
    const { cols, rows } = SIZES[moved.size];
    const off = item.x < 0 || item.y < 0 || item.x + item.w > cols || item.y + item.h > rows;
    const overlaps = moved.items.some((o) => o !== item && o.x < item.x + item.w && item.x < o.x + o.w && o.y < item.y + item.h && item.y < o.y + o.h);
    if (off || overlaps) expect(() => checkDesign(moved)).toThrow(/overlap or don't fit/);
    else expect(() => checkDesign(moved)).not.toThrow();
  }));
});

test("a block the script doesn't know asks for a newer script", async () => {
  await fc.assert(fc.property(designArb, fc.string({ minLength: 1 }).filter((s) => !(s in BLOCKS)), (design, name) => {
    fc.pre(design.items.length > 0);
    const changed = structuredClone(design);
    const first = changed.items[0];
    if (first) first.block = name;
    expect(() => checkDesign(changed)).toThrow(/newer fitget script/);
  }));
});

test("packing a design for the QR code loses nothing", async () => {
  await fc.assert(fc.property(designArb, (design) => { expect(unpackDesign(packDesign(design))).toEqual(design); }));
});

test("cell sizes add up: two neighbours and the gap between them fill the area they span", async () => {
  await fc.assert(fc.property(sizeArb, fc.nat(), fc.nat(), (size, a, b) => {
    const { cols, rows } = SIZES[size];
    const w1 = 1 + (a % (cols - 1)); const w2 = cols - w1;
    const h1 = 1 + (b % (rows - 1)); const h2 = rows - h1;
    expect(areaSize(size, { w: w1, h: 1 }).width + GAP + areaSize(size, { w: w2, h: 1 }).width).toBeCloseTo(areaSize(size, { w: cols, h: 1 }).width, 6);
    expect(areaSize(size, { w: 1, h: h1 }).height + GAP + areaSize(size, { w: 1, h: h2 }).height).toBeCloseTo(areaSize(size, { w: 1, h: rows }).height, 6);
  }));
});

test("days step forward and back to where they started, and sort in time order", async () => {
  const day = fc.date({ min: new Date("2000-01-01"), max: new Date("2090-01-01"), noInvalidDate: true }).map((d) => d.toISOString().slice(0, 10));
  await fc.assert(fc.property(day, fc.integer({ min: -4000, max: 4000 }), (d, n) => {
    expect(addDays(addDays(d, n), -n)).toBe(d);
    if (n > 0) expect(addDays(d, n) > d).toBe(true);
    expect(addDays(d, n)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  }));
});

test("every metric formats any finite value without NaN, undefined or Infinity", async () => {
  await fc.assert(fc.property(fc.constantFrom(...Object.keys(METRICS)), fc.double({ min: -1e6, max: 1e6, noNaN: true }), (id, value) => {
    expect(format(id, value)).not.toMatch(/NaN|undefined|null|Infinity/);
  }));
});

test("random designs draw without garbage text, with a year of data and with none", async () => {
  const today = new Date(FIXED_NOW).toISOString().slice(0, 10);
  const full = new HealthData(sampleHistory(today), today);
  const empty = new HealthData({}, today);
  const texts = (node: { type?: string; value?: string; children?: unknown[] }): string[] => (node.type === "text" ? [node.value ?? ""] : (node.children ?? []).flatMap((c) => texts(c as typeof node)));
  await fc.assert(fc.property(designArb, (design) => {
    for (const d of [full, empty]) expect(texts(drawDesign(checkDesign(design), d) as never).join(" ")).not.toMatch(/NaN|undefined|null|Infinity|Invalid/);
  }), { numRuns: 60 });
});

test("the layout generator makes busy layouts, not just empty grids", async () => {
  const counts = (await fc.sample(designArb, { numRuns: 300, seed: 1 })).map((d) => d.items.length);
  expect(Math.max(...counts)).toBeGreaterThanOrEqual(4);
  expect(counts.filter((n) => n >= 2).length).toBeGreaterThan(60);
});
