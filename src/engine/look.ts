import type { Box } from "./blocks";
import { clamp } from "./metrics";
import { type HueName, HUES, type Mode } from "./palette";

let mode: Mode = "auto";
/** Fixes light or dark colors for the widget being drawn, or follows the appearance with "auto". */
export const setMode = (next: Mode) => { mode = next; };
export function tone(light: string, dark: string, alpha = 1) {
  if (mode === "auto") return Color.dynamic(new Color(light, alpha), new Color(dark, alpha));
  return new Color(mode === "light" ? light : dark, alpha);
}
export const ink = () => tone("#191919", "#efefef");
export const muted = () => tone("#5f5f5f", mode === "dark" ? "#c4c4c8" : "#9c9c9c");
export const faint = () => tone("#191919", "#ffffff", mode === "dark" ? 0.12 : 0.07);
export const hue = (name: HueName, alpha = 1) => tone(...HUES[name], alpha);

export function column(parent: WidgetContainer) {
  const stack = parent.addStack();
  stack.layoutVertically();
  return stack;
}

export function row(parent: WidgetContainer, spacing = 0) {
  const stack = parent.addStack();
  stack.centerAlignContent();
  stack.spacing = spacing;
  return stack;
}

export function text(parent: WidgetContainer, string: string, font: Font, color = ink()) {
  const label = parent.addText(string);
  label.font = font;
  label.textColor = color;
  label.lineLimit = 1;
  label.minimumScaleFactor = 0.6;
  return label;
}
export const small = (parent: WidgetContainer, string: string, color = muted(), size = 11) => text(parent, string, Font.mediumSystemFont(size), color);

export function paragraph(parent: WidgetContainer, string: string, size = 12, color = ink(), lines = 0) {
  const label = text(parent, string, Font.mediumSystemFont(size), color);
  label.lineLimit = lines;
  return label;
}

export function icon(parent: WidgetContainer, name: string, size: number, color: Color) {
  const symbol = SFSymbol.named(name);
  symbol.applyFont(Font.semiboldSystemFont(size));
  const image = parent.addImage(symbol.image);
  image.imageSize = new Size(size + 3, size + 3);
  image.tintColor = color;
}

/** The icon and name at the top of a block, with an optional note on the right. */
export function heading(b: Pick<Box, "box" | "color">, name: string, symbol: string, note?: string | null) {
  const line = row(b.box, 4);
  icon(line, symbol, 10, b.color());
  small(line, name);
  line.addSpacer();
  if (note) small(line, note, muted(), 10);
  return line;
}

/** "7h 22m" with large digits and smaller units on a shared baseline. */
export function figure(parent: WidgetContainer, value: string, size: number, color = ink()) {
  const line = parent.addStack();
  line.bottomAlignContent();
  line.size = new Size(0, Math.ceil(size * 1.2)); // SwiftUI shrinks text that shares its height with open spacers
  const unitSize = Math.max(9, Math.round(size * 0.56));
  (value.match(/[+−]?[\d.,:\s\u00a0\u202f]*\d|[^\d\s+−]+/g) ?? []).forEach((part, i) => {
    const isUnit = !/\d/.test(part) && part !== "–";
    if (i) line.addSpacer(isUnit ? 1.5 : size * 0.16);
    const box = line.addStack();
    // Bottom alignment ignores baselines, so lift the units by the difference.
    if (isUnit) box.setPadding(0, 0, (size - unitSize) * 0.22, 0);
    text(box, part.trim(), Font.semiboldRoundedSystemFont(isUnit ? unitSize : size), isUnit ? muted() : color);
  });
}

/** The largest size up to `most` at which a figure fits this width. Text that shrinks by itself ends in dots first. */
export function figureSize(value: string, width: number, most: number) {
  const count = (pattern: RegExp) => (value.match(pattern) ?? []).length;
  const needed = count(/\d/g) * most * 0.62 + count(/[.,:+−]/g) * most * 0.27 + count(/[a-z%°]/gi) * 7 + count(/\s/g) * 2;
  return Math.min(most, Math.max(9, Math.floor((most * width) / needed)));
}

/** A filled pill made from an empty stack. */
export function bar(parent: WidgetContainer, width: number, height: number, color: Color, radius = Math.min(width, height) / 2) {
  const shape = parent.addStack();
  shape.size = new Size(Math.max(width, 1), height);
  shape.backgroundColor = color;
  shape.cornerRadius = radius;
}

/**
 * A drawing in one hue on a clear ground. iOS keeps its transparency on Tinted and Clear Home Screens,
 * and the tint follows light and dark mode, which pixels alone can't.
 */
export interface Pen {
  line(points: [number, number][], thickness: number, alpha?: number): void;
  block(x: number, y: number, w: number, h: number, radius: number, alpha?: number): void;
  dot(x: number, y: number, r: number, alpha?: number): void;
}
export function drawing(parent: WidgetContainer, width: number, height: number, hueName: HueName, draw: (pen: Pen) => void) {
  const context = new DrawContext();
  context.size = new Size(width, height);
  context.opaque = false;
  context.respectScreenScale = true;
  draw({
    line(points, thickness, alpha = 1) {
      const path = new Path();
      points.forEach(([x, y], i) => { if (i) path.addLine(new Point(x, y)); else path.move(new Point(x, y)); });
      context.addPath(path);
      context.setStrokeColor(hue(hueName, alpha));
      context.setLineWidth(thickness);
      context.strokePath();
    },
    block(x, y, w, h, radius, alpha = 1) {
      const path = new Path();
      const r = Math.min(radius, w / 2, h / 2);
      path.addRoundedRect(new Rect(x, y, w, h), r, r);
      context.addPath(path);
      context.setFillColor(hue(hueName, alpha));
      context.fillPath();
    },
    dot(x, y, r, alpha = 1) {
      context.setFillColor(hue(hueName, alpha));
      context.fillEllipse(new Rect(x - r, y - r, 2 * r, 2 * r));
    },
  });
  const image = parent.addImage(context.getImage());
  image.imageSize = new Size(width, height);
  image.tintColor = hue(hueName);
}

export function ring(parent: WidgetContainer, share: number, diameter: number, thickness: number, color: Color, track = faint()) {
  const stack = parent.addProgress(clamp(share * 100, 0, 100), { style: "circular", progressColor: color, trackColor: track, thickness });
  stack.size = new Size(diameter, diameter);
  stack.centerAlignContent();
  return stack;
}
