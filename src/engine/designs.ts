import { blockById, BLOCKS, hueOf, optionsOf } from "./blocks";
import { faint, hue, setMode, tone } from "./look";
import type { HealthData } from "./metrics";
import { AUTO_THEME, type HueName, HUES, THEMES } from "./palette";

// ---------- Designs ----------

export type SizeName = "small" | "medium" | "large";
export interface Item { block: string; x: number; y: number; w: number; h: number; options?: Partial<Record<string, string | number>> & { color?: HueName } }
export interface Design { name: string; size: SizeName; theme: string; items: Item[] }
export interface Area { x: number; y: number; w: number; h: number }
export interface Cut { area: Area; item?: Item; axis?: "rows" | "columns"; parts?: Cut[] }

export const SIZES: Record<SizeName, { cols: number; rows: number }> = { small: { cols: 2, rows: 2 }, medium: { cols: 4, rows: 2 }, large: { cols: 4, rows: 4 } };
export const item = (block: string, x: number, y: number, w: number, h: number, options?: Item["options"]): Item => ({ block, x, y, w, h, ...(options && { options }) });
export const DEFAULTS: Record<SizeName, Design> = {
  small: { name: "Today", size: "small", theme: "auto", items: [item("today", 0, 0, 2, 2)] },
  medium: { name: "Today", size: "medium", theme: "auto", items: [item("sleep", 0, 0, 2, 2), item("number", 2, 0, 2, 1, { metric: "hrv" }), item("macros", 2, 1, 2, 1)] },
  large: {
    name: "Today", size: "large", theme: "auto",
    items: [item("sleep", 0, 0, 4, 2), item("trend", 0, 2, 2, 1, { metric: "hrv" }), item("macros", 2, 2, 2, 1), item("trend", 0, 3, 2, 1, { metric: "restingHr" }), item("goal", 2, 3, 2, 1, { metric: "steps" })],
  },
};

/** Throws a sentence for the person when a design can't be drawn. */
export function checkDesign(input: unknown): Design {
  if (typeof input !== "object" || input === null) throw new Error("This isn't a fitget design.");
  const design = input as Design;
  const grid = (SIZES as Partial<Record<string, { cols: number; rows: number }>>)[design.size];
  if (!grid || !Array.isArray(design.items) || typeof design.name !== "string") throw new Error("This isn't a fitget design.");
  const taken = new Set<string>();
  for (const it of design.items) {
    const block = BLOCKS[it.block];
    if (!block?.sizes.some(([w, h]) => w === it.w && h === it.h)) throw new Error("This design needs a newer fitget script. Copy the latest one from the designer.");
    for (const [key, option] of Object.entries(block.options ?? {})) {
      const value = it.options?.[key];
      if (value !== undefined && (option.list ? !(option.list as (string | number)[]).includes(value) : !(typeof value === "number" && Number.isFinite(value) && value > 0))) throw new Error("This design has a setting this fitget script doesn't know.");
    }
    if (it.options?.color && !(HUES as Partial<Record<string, unknown>>)[it.options.color]) throw new Error("This design has a color this fitget script doesn't know.");
    for (let x = it.x; x < it.x + it.w; x++) {
      for (let y = it.y; y < it.y + it.h; y++) {
        if (!(x >= 0 && y >= 0 && x < grid.cols && y < grid.rows) || taken.has(`${x},${y}`)) throw new Error("Blocks in this design overlap or don't fit.");
        taken.add(`${x},${y}`);
      }
    }
  }
  if (!THEMES[design.theme]) design.theme = "auto";
  return design;
}

export const GAP = 8;
export const PADDING = 14;
/** Widget sizes in points by screen width, from Apple's guidelines. Screens in between round down. */
export function widgetSize(size: SizeName): [number, number] {
  const { width, height } = Device.screenSize();
  const screen = Math.min(width, height);
  const [short, wide, tall] = screen >= 428 ? [170, 364, 382] : screen >= 390 ? [158, 338, 354] : screen >= 375 ? [155, 329, 345] : [141, 292, 311];
  return ({ small: [short, short], medium: [wide, short], large: [wide, tall] } as Record<SizeName, [number, number]>)[size];
}

/** Widget sizes on a Mac desktop, in points. An iPhone's widgets take these when the Mac shows them. */
export const MAC_FRAMES: Record<SizeName, [number, number]> = { small: [164, 164], medium: [344, 164], large: [344, 344] };

/** Points covered by an area of grid cells, with the gaps inside it. `frame` is the widget's size in points. Hosts that know it, such as WidgetKit's displaySize, pass it in. */
export function areaSize(size: SizeName, { w, h }: Pick<Area, "w" | "h">, frame: [number, number] = widgetSize(size)) {
  const { cols, rows } = SIZES[size];
  const [width, height] = frame;
  const cell = (length: number, count: number) => (length - 2 * PADDING - (count - 1) * GAP) / count;
  return new Size(w * cell(width, cols) + (w - 1) * GAP, h * cell(height, rows) + (h - 1) * GAP);
}

/**
 * Scriptable can only nest rows and columns, so cut the grid along any line that no block crosses,
 * and again inside each part, until every part is one block or empty.
 */
export function split(items: Item[], area: Area): Cut {
  const inside = items.filter((i) => i.x < area.x + area.w && i.x + i.w > area.x && i.y < area.y + area.h && i.y + i.h > area.y);
  if (!inside.length) return { area };
  const [only] = inside;
  if (inside.length === 1 && only?.w === area.w && only.h === area.h) return { area, item: only };
  for (const [axis, start, size] of [["rows", "y", "h"], ["columns", "x", "w"]] as const) {
    const cuts = [area[start]];
    for (let at = area[start] + 1; at < area[start] + area[size]; at++) if (!inside.some((i) => i[start] < at && i[start] + i[size] > at)) cuts.push(at);
    if (cuts.length === 1) continue;
    cuts.push(area[start] + area[size]);
    return { area, axis, parts: cuts.slice(0, -1).map((from, n) => split(inside, { ...area, [start]: from, [size]: (cuts[n + 1] ?? from) - from })) };
  }
  throw new Error("Blocks in this design interlock. Move one of them.");
}

export function drawDesign(design: Design, d: HealthData, frame: [number, number] = widgetSize(design.size)) {
  const theme = THEMES[design.theme] ?? AUTO_THEME;
  setMode(theme.mode);
  const widget = new ListWidget();
  if (theme.transparent) widget.backgroundStyle = "transparent";
  else if (theme.colors) {
    const gradient = new LinearGradient();
    gradient.colors = theme.colors.map((c) => new Color(c));
    gradient.locations = [0, 1];
    widget.backgroundGradient = gradient;
  } else widget.backgroundColor = tone("#ffffff", "#191919");
  widget.setPadding(PADDING, PADDING, PADDING, PADDING);

  const { cols, rows } = SIZES[design.size];

  const place = (parent: WidgetContainer, node: Cut) => {
    const box = parent.addStack();
    box.size = areaSize(design.size, node.area, frame);
    if (node.item) { drawBlock(box, node.item, d); return; }
    if (!node.parts) return;
    if (node.axis === "rows") box.layoutVertically();
    node.parts.forEach((part, i) => {
      if (i) box.addSpacer(GAP);
      place(box, part);
    });
  };
  place(widget, split(design.items, { x: 0, y: 0, w: cols, h: rows }));
  return widget;
}

export function drawBlock(box: WidgetStack, it: Item, d: HealthData) {
  const block = blockById(it.block);
  const pad = block.plain ? 2 : it.w === 1 ? 8 : 10;
  const [vertical, horizontal] = [block.plain ? 1 : it.h === 1 ? 7 : 8, pad];
  box.layoutVertically();
  box.setPadding(vertical, horizontal, vertical, horizontal);
  if (!block.plain) {
    box.backgroundColor = faint();
    box.cornerRadius = 14;
  }
  const name = hueOf(it);
  block.draw({
    box, d, o: optionsOf(it), cols: it.w, rows: it.h, hue: name, color: (alpha?: number) => hue(name, alpha),
    w: box.size.width - 2 * horizontal, h: box.size.height - 2 * vertical,
  });
}
/** Lists instead of named fields keep the QR code small enough to scan. */
export type PackedItem = [string, number, number, number, number, Item["options"]?];
export type PackedDesign = [string, SizeName, string, PackedItem[]];
export const packDesign = ({ name, size, theme, items }: Design): PackedDesign => [name, size, theme, items.map(({ block, x, y, w, h, options }): PackedItem => (options ? [block, x, y, w, h, options] : [block, x, y, w, h]))];
export const unpackDesign = ([name, size, theme, items]: PackedDesign): Design => ({ name, size, theme, items: items.map(([block, x, y, w, h, options]) => ({ block, x, y, w, h, ...(options && { options }) })) });
