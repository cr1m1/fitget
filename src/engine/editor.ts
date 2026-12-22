// The designers' editing rules, without any UI: where blocks fit, and how each edit changes a design.
// The web designer and the Mac app both call these, so a block moves the same way in each.
// Every function returns a new design, or a message for the person when the edit can't happen.
import { BLOCKS, blockById } from "./blocks";
import { checkDesign, type Design, type Item, type SizeName, SIZES } from "./designs";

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

/** Adds a block at its first size that fits, preferring 2×2, near the picked cell if there is one. */
export function addBlock(design: Design, block: string, near: { x: number; y: number } | null, options?: Item["options"]): Edit {
  const sizes = blockById(block).sizes;
  const preferred = [...sizes].sort((a, b) => (a.join() === "2,2" ? -1 : 0) - (b.join() === "2,2" ? -1 : 0));
  for (const [w, h] of preferred) {
    const blocked = near && !fits(design, { ...near, w, h }) && sizes.some(([a, b]) => fits(design, { ...near, w: a, h: b }));
    const place = blocked ? null : room(design, w, h, near ?? undefined);
    if (!place) continue;
    const next = copy(design);
    next.items.push({ block, ...place, w, h, ...(options && { options }) });
    return { design: next, selected: next.items.length - 1 };
  }
  return { message: design.size === "large" ? "No room. Remove or shrink a block first." : "No room. Remove a block or pick a larger widget." };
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

/** Changes the widget size, dropping blocks that no longer fit. */
export function resizeWidget(design: Design, size: SizeName): Edit {
  const { cols, rows } = SIZES[size];
  const keep = design.items.filter((it) => it.x + it.w <= cols && it.y + it.h <= rows);
  const lost = design.items.length - keep.length;
  return {
    design: { ...copy(design), size, items: clone(keep) }, selected: null,
    ...(lost && { message: `${lost} ${lost === 1 ? "block" : "blocks"} didn't fit. Undo brings ${lost === 1 ? "it" : "them"} back.` }),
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

/** So "vo2" finds "VO₂". */
/** What the designers call each option. */
export const OPTION_NAMES: Partial<Record<string, string>> = { metric: "Shows", second: "Second", third: "Third", other: "Against", when: "Compare", range: "Period", goal: "Daily goal", set: "Metrics" };
/** Blocks that draw in many colours, so they have no colour to pick. */
export const NO_COLOR = new Set(["rings", "table", "changes", "updated"]);

export const plainText = (text: string) => text.normalize("NFKD").toLowerCase();

export const blockGroups = () => ["All", ...new Set(Object.values(BLOCKS).map((b) => b.group))];
