// The designers' editing rules, without any UI: where blocks fit, and how each edit changes a design.
// The web designer and the Mac app both call these, so a block moves the same way in each.
// Every function returns a new design, or a message for the person when the edit can't happen.
import { BLOCKS, blockById, TABLES } from "./blocks";
import { checkDesign, type Design, type Item, type SizeName, SIZES } from "./designs";
import { METRICS } from "./metrics";

/** A deep copy of plain JSON data. structuredClone isn't in JavaScriptCore or Scriptable. */
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export interface Area { x: number; y: number; w: number; h: number }
export type Edit = { design: Design; selected?: number | null; message?: string } | { message: string; design?: undefined };

export const copy = (design: Design): Design => clone(design);
export const valid = (design: unknown): Design | null => { try { return checkDesign(clone(design)); } catch { return null; } };

const covers = (a: Area, b: Area) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function fits(design: Design, area: Area, skip?: number) {
  const { cols, rows } = SIZES[design.size];
  return area.x >= 0 && area.y >= 0 && area.x + area.w <= cols && area.y + area.h <= rows && !design.items.some((it, i) => i !== skip && covers(it, area));
}

/** The free place for a w×h block closest to a wanted cell, or null. */
export function room(design: Design, w: number, h: number, near: { x: number; y: number } = { x: 0, y: 0 }, skip?: number) {
  const { cols, rows } = SIZES[design.size];
  const places: { x: number; y: number }[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (fits(design, { x, y, w, h }, skip)) places.push({ x, y });
  const away = (p: { x: number; y: number }) => Math.abs(p.x - near.x) + Math.abs(p.y - near.y);
  return places.sort((a, b) => away(a) - away(b))[0] ?? null;
}

const ORDER: SizeName[] = ["small", "medium", "large"];
const title = (size: SizeName) => size.charAt(0).toUpperCase() + size.slice(1);
/** A block's sizes in the order a new one tries them: 2×2 first, then as the block lists them. */
const preferred = (block: string) => [...blockById(block).sizes].sort((a, b) => (a.join() === "2,2" ? -1 : 0) - (b.join() === "2,2" ? -1 : 0));

/** Where a new block would go in a design as it is, or null. */
function spot(design: Design, block: string, near: { x: number; y: number } | null) {
  const sizes = preferred(block);
  for (const [w, h] of sizes) {
    const blocked = near && !fits(design, { ...near, w, h }) && sizes.some(([a, b]) => fits(design, { ...near, w: a, h: b }));
    const place = blocked ? null : room(design, w, h, near ?? undefined);
    if (place) return { ...place, w, h };
  }
  return null;
}

/** The widget size a new block needs: this design's, the next larger one with room, or null when even large is full. */
export function sizeFor(design: Design, block: string): SizeName | null {
  return ORDER.slice(ORDER.indexOf(design.size)).find((size) => spot({ ...design, size }, block, null)) ?? null;
}

/** Adds a block near the picked cell, if there is one. A widget without room grows, so a click always shows something. */
export function addBlock(design: Design, block: string, near: { x: number; y: number } | null, options?: Item["options"]): Edit {
  const size = sizeFor(design, block);
  const place = size && spot({ ...design, size }, block, near);
  if (!place) return { message: "This widget is full. Remove or shrink a block to make room." };
  const next = { ...copy(design), size };
  next.items.push({ block, ...place, ...(options && { options }) });
  return {
    design: next, selected: next.items.length - 1,
    ...(size !== design.size && { message: `${blockById(block).name} needs more room, so your widget is now ${title(size)}.` }),
  };
}

export function removeBlock(design: Design, index: number): Edit {
  const next = copy(design);
  next.items.splice(index, 1);
  return { design: next, selected: null };
}

/** Moves a block to a cell, swapping with a block of the same size that is there. */
export function moveBlock(design: Design, index: number, x: number, y: number): Edit {
  const next = copy(design);
  const it = next.items[index];
  if (!it) return { message: "That block is gone." };
  const other = next.items.find((o, i) => i !== index && o.x === x && o.y === y && o.w === it.w && o.h === it.h);
  if (other) { [other.x, other.y, it.x, it.y] = [it.x, it.y, x, y]; return { design: next, selected: index }; }
  if (fits(next, { ...it, x, y }, index)) { Object.assign(it, { x, y }); return { design: next, selected: index }; }
  return { message: "That spot is taken." };
}

export function resizeBlock(design: Design, index: number, w: number, h: number): Edit {
  const it = design.items[index];
  if (!it) return { message: "That block is gone." };
  const place = room(design, w, h, it, index);
  if (!place) return { message: "No room for that size." };
  const next = copy(design);
  Object.assign(next.items[index] ?? {}, place, { w, h });
  return { design: next, selected: index };
}

export function duplicateBlock(design: Design, index: number): Edit {
  const it = design.items[index];
  if (!it) return { message: "That block is gone." };
  const place = room(design, it.w, it.h, it);
  if (!place) return { message: "No room for a copy." };
  const next = copy(design);
  next.items.push({ ...clone(it), ...place });
  return { design: next, selected: next.items.length - 1 };
}

/**
 * Changes the widget size. Blocks stay where they are when they can. The rest move, then shrink, and only a
 * block that fits nowhere is left out.
 */
export function resizeWidget(design: Design, size: SizeName): Edit {
  const next: Design = { ...copy(design), size, items: [] };
  let lost = 0;
  for (const it of clone(design.items).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const smaller = blockById(it.block).sizes.filter(([w, h]) => w <= it.w && h <= it.h).sort((a, b) => b[0] * b[1] - a[0] * a[1]);
    let found: Area | null = null;
    for (const [w, h] of smaller) {
      const place = room(next, w, h, it);
      if (place) { found = { ...place, w, h }; break; }
    }
    if (found) next.items.push({ ...it, ...found });
    else lost++;
  }
  return {
    design: next, selected: null,
    ...(lost && { message: `Removed ${lost} ${lost === 1 ? "block that doesn't" : "blocks that don't"} fit in a ${size} widget.` }),
  };
}

/** Sets one option. The block's own default, or undefined, removes it again. A new metric drops the old goal. */
export function setOption(design: Design, index: number, key: string, value: string | number | undefined, standard: unknown): Edit {
  const next = copy(design);
  const it = next.items[index];
  if (!it) return { message: "That block is gone." };
  const drop = value === undefined || value === standard;
  const options = Object.fromEntries(Object.entries({ ...it.options, [key]: value }).filter(([k]) => !(drop && k === key) && !(key === "metric" && k === "goal")));
  if (Object.keys(options).length) it.options = options;
  else delete it.options;
  return { design: next, selected: index };
}

/** Undo and redo keep whole designs, up to a hundred steps. */
export interface History { past: Design[]; present: Design; future: Design[] }
export const startHistory = (design: Design): History => ({ past: [], present: design, future: [] });
export function commit(history: History, design: Design): History {
  if (JSON.stringify(design) === JSON.stringify(history.present)) return history;
  return { past: [...history.past.slice(-99), history.present], present: design, future: [] };
}
export function undo(history: History): History {
  const previous = history.past[history.past.length - 1];
  return previous ? { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] } : history;
}
export function redo(history: History): History {
  const [next, ...rest] = history.future;
  return next ? { past: [...history.past, history.present], present: next, future: rest } : history;
}

/** What the designers call each option. */
export const OPTION_NAMES: Partial<Record<string, string>> = { metric: "Shows", second: "Second", third: "Third", other: "Against", when: "Compare", range: "Period", goal: "Daily goal", set: "Metrics" };
/** Blocks that draw in many colours, so they have no colour to pick. */
export const NO_COLOR = new Set(["rings", "table", "changes", "updated"]);

/** So "vo2" finds "VO₂". */
export const plainText = (text: string) => text.normalize("NFKD").toLowerCase();

/** What the library can be narrowed to. Sleep, Body, Activity and Food also list every chart that can show them. */
export const TOPICS = ["All", "Overview", "Sleep", "Body", "Activity", "Food", "Charts"];

/** A block the library offers, already set to the metric that was asked for. `w` and `h` are its preview's size. */
export interface Found { block: string; group: string; w: number; h: number; options?: NonNullable<Item["options"]> }

/** The blocks for a topic and some words, best matches first. Searching "water" finds charts that can show water. */
export function findBlocks(topic: string, query = ""): Found[] {
  const words = plainText(query.trim());
  const about = topic === "Overview" || topic === "Charts" ? undefined : TABLES[topic];
  const found = Object.entries(BLOCKS).flatMap(([id, block]): Found[] => {
    const metric = block.group === "Charts" ? block.options?.metric : undefined;
    const list = metric?.kind === "metric" ? metric.list : [];
    const own = topic === "All" || block.group === topic;
    // A chart belongs to a topic when it can show one of the topic's metrics.
    const allowed = own ? list : list.filter((m) => about?.includes(m));
    if (!own && !allowed.length) return [];
    const standard = String(metric?.value ?? "");
    const first = own || allowed.includes(standard) ? standard : about?.find((m) => allowed.includes(m)) ?? standard;
    const named = !words || plainText(`${block.name} ${block.about} ${block.group}`).includes(words);
    const match = words ? allowed.find((m) => plainText(METRICS[m]?.name ?? "").includes(words)) : undefined;
    if (!named && !match) return [];
    const shows = match ?? first;
    const [w, h] = preferred(id)[0] ?? [1, 1];
    return [{ block: id, group: block.group, w, h, ...(shows !== standard && { options: { metric: shows } }) }];
  });
  // The topic's own blocks come before charts that can also show it.
  return about ? [...found.filter((f) => f.group === topic), ...found.filter((f) => f.group !== topic)] : found;
}
