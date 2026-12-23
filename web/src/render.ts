// Draws a widget tree from designer/shim.js as HTML. Rules follow SwiftUI: a stack hugs its content
// unless it holds an open spacer or has a set size.
import type { WidgetNode } from "./engine";
import { ICONS } from "./icons";

/** How a widget is shown. Tinted follows iOS and macOS: every color turns white and keeps its opacity. */
export type Look = "light" | "dark" | "tinted";
export const LOOKS: { id: Look; name: string }[] = [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }, { id: "tinted", name: "Tinted" }];
interface Tone { hex: string; alpha: number }
interface Paint { light: Tone; dark: Tone }
interface Extent { width: number; height: number }
type Step = [string, number, number, number?, number?, number?];
interface Op { kind: "fill" | "stroke"; steps: Step[]; alpha: number; width?: number }
interface Node extends WidgetNode {
  type: string; children?: Node[]; length?: number | null; axis?: "h" | "v"; align?: "top" | "center" | "bottom";
  size?: Extent | null; spacing?: number; padding?: number[] | null; cornerRadius?: number;
  backgroundColor?: Paint | null; backgroundGradient?: { colors: Paint[] } | null;
  progress?: { value: number; thickness: number; progressColor: Paint; trackColor: Paint } | null;
  value?: string; font?: { size: number; weight: string }; textColor?: Paint; lineLimit?: number; minimumScaleFactor?: number;
  drawing?: { width: number; height: number; ops: Op[] }; imageSize?: Extent | null; tintColor?: Paint | null; symbol?: string;
}

const SVG = "http://www.w3.org/2000/svg";
const FITS = new WeakMap<HTMLElement, { size: number; least: number }>();

export function renderWidget(root: WidgetNode, look: Look): HTMLElement {
  const color = (c: Paint) => { const { hex, alpha } = c[look === "light" ? "light" : "dark"]; return (look === "tinted" ? "#ffffff" : hex) + Math.round(alpha * 255).toString(16).padStart(2, "0"); };
  const svg = (tag: string, attributes: Record<string, string | number>, parent?: Element) => {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    parent?.append(node);
    return node;
  };

  /** Whether a node grows to fill its parent along "h" or "v". */
  function grows(node: Node, axis: "h" | "v", inAxis?: "h" | "v"): boolean {
    if (node.type === "spacer") return node.length === null && axis === inAxis;
    if (node.type !== "stack" || (node.size?.[axis === "h" ? "width" : "height"] ?? 0) > 0) return false;
    return (node.children ?? []).some((child) => grows(child, axis, node.axis));
  }

  function shape(steps: Step[]) {
    return steps.map(([kind, x, y, w = 0, h = 0, radius = 0]) => {
      if (kind === "M" || kind === "L") return `${kind}${x} ${y}`;
      const r = kind === "E" ? w / 2 : radius;
      return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;
    }).join("");
  }

  function image(node: Node) {
    const tint = node.tintColor ? color(node.tintColor) : "currentColor";
    if (node.drawing) {
      const { width, height, ops } = node.drawing;
      const el = svg("svg", { width: node.imageSize?.width ?? width, height: node.imageSize?.height ?? height, viewBox: `0 0 ${width} ${height}` });
      for (const op of ops) {
        svg("path", op.kind === "fill" ? { d: shape(op.steps), fill: tint, "fill-opacity": op.alpha }
          : { d: shape(op.steps), fill: "none", stroke: tint, "stroke-opacity": op.alpha, "stroke-width": op.width ?? 1, "stroke-linejoin": "round" }, el);
      }
      return el;
    }
    const size = (node.imageSize?.width ?? (typeof node.size === "number" ? node.size : 17)) * 1.1;
    const solid = /^(moon|heart|drop|flame)\.fill$/.test(node.symbol ?? "");
    const el = svg("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: solid ? tint : "none", stroke: tint, "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round" });
    el.style.margin = `${-size / 22}px`; // drawn 10% larger to match SF Symbols, without taking more room
    el.innerHTML = ICONS[node.symbol ?? ""] ?? "";
    return el;
  }

  function text(node: Node) {
    const el = document.createElement("p");
    el.textContent = node.value ?? "";
    const { size, weight } = node.font ?? { size: 12, weight: "regular" };
    const weights: Partial<Record<string, number>> = { regular: 400, medium: 500, semibold: 600, bold: 700 };
    Object.assign(el.style, { fontSize: `${size}px`, fontWeight: String(weights[weight] ?? 400), color: node.textColor ? color(node.textColor) : "" });
    if (node.lineLimit === 1) {
      Object.assign(el.style, { whiteSpace: "nowrap", overflow: "hidden" });
      FITS.set(el, { size, least: node.minimumScaleFactor ?? 1 });
    }
    return el;
  }

  function draw(node: Node, parentAxis?: "h" | "v"): Element {
    if (node.type === "spacer") {
      const el = document.createElement("i");
      el.style.flex = node.length === null || node.length === undefined ? "1 1 0" : `0 0 ${node.length}px`;
      return el;
    }
    if (node.type === "image") return image(node);
    if (node.type === "text") return text(node);
    const el = document.createElement("div");
    const vertical = node.type === "widget" || node.axis === "v";
    el.className = "node";
    const aligns = { top: "flex-start", center: "center", bottom: "flex-end" };
    Object.assign(el.style, {
      flexDirection: vertical ? "column" : "row",
      alignItems: node.progress ? "center" : vertical ? "flex-start" : aligns[node.align ?? "top"],
      borderRadius: node.cornerRadius ? `${node.cornerRadius}px` : "",
      background: node.backgroundGradient ? `linear-gradient(${node.backgroundGradient.colors.map(color).join(",")})` : node.backgroundColor ? color(node.backgroundColor) : "",
    });
    if (node.spacing) el.style.gap = `${node.spacing}px`;
    if (node.padding) el.style.padding = node.padding.map((n) => `${n}px`).join(" ").replace(/^(\S+) (\S+) (\S+) (\S+)$/, "$1 $4 $3 $2");
    const width = node.size?.width ?? 0;
    const height = node.size?.height ?? 0;
    if (width > 0) el.style.width = `${width}px`;
    if (height > 0) el.style.height = `${height}px`;
    if (!(width > 0 || height > 0)) el.classList.add("can");
    if (parentAxis) {
      const cross = parentAxis === "h" ? "v" : "h";
      if (grows(node, parentAxis)) el.style.flex = "1 1 0";
      if (grows(node, cross)) el.style.alignSelf = "stretch";
    }
    if (node.progress && node.size) {
      const { value, thickness, progressColor, trackColor } = node.progress;
      const side = node.size.width;
      const radius = (side - thickness) / 2;
      const length = 2 * Math.PI * radius;
      Object.assign(el.style, { position: "relative", justifyContent: "center" });
      const ring = svg("svg", { width: side, height: side, style: "position:absolute;inset:0;transform:rotate(-90deg)" });
      const circle = (stroke: string, more: Record<string, string> = {}) => svg("circle", { cx: side / 2, cy: side / 2, r: radius, fill: "none", stroke, "stroke-width": thickness, ...more }, ring);
      circle(color(trackColor));
      if (value > 0) circle(color(progressColor), { "stroke-linecap": "round", "stroke-dasharray": `${(length * value) / 100} ${length}` });
      el.append(ring);
    }
    for (const child of node.children ?? []) el.append(draw(child, vertical ? "v" : "h"));
    return el;
  }
  return draw(root) as HTMLElement;
}

/** Shrinks single-line text that doesn't fit, as minimumScaleFactor does. Call once the widget is on the page. */
export function fitText(element: HTMLElement) {
  // A smaller text gives its neighbours room or takes some from them, so settle in a few rounds.
  for (let round = 0; round < 4; round++) {
    let changed = false;
    for (const p of element.querySelectorAll("p")) {
      const fit = FITS.get(p);
      const now = Number.parseFloat(p.style.fontSize);
      if (!fit || p.scrollWidth <= p.clientWidth + 0.5 || now <= fit.size * fit.least) continue;
      p.style.fontSize = `${Math.max(fit.size * fit.least, now * (p.clientWidth / p.scrollWidth) * 0.98)}px`;
      changed = true;
    }
    if (!changed) return;
  }
}
