// Draws a widget made with shim.js as HTML. Rules follow SwiftUI: a stack hugs its content
// unless it holds an open spacer or has a set size.

function renderWidget(root, scheme) {
  const color = (c) => { const { hex, alpha } = c[scheme]; return hex + Math.round(alpha * 255).toString(16).padStart(2, "0"); };
  const SVG = "http://www.w3.org/2000/svg";
  const svg = (tag, attributes, parent) => {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    parent?.append(node);
    return node;
  };

  /** Whether a node grows to fill its parent along "h" or "v". */
  function grows(node, axis, inAxis) {
    if (node.type === "spacer") return node.length === null && axis === inAxis;
    if (node.type !== "stack" || node.size?.[axis === "h" ? "width" : "height"] > 0) return false;
    return node.children.some((child) => grows(child, axis, node.axis));
  }

  function shape(steps) {
    return steps.map(([kind, x, y, w, h, r]) => {
      if (kind === "M" || kind === "L") return `${kind}${x} ${y}`;
      if (kind === "E") r = w / 2;
      return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;
    }).join("");
  }

  function image(node) {
    const tint = node.tintColor ? color(node.tintColor) : "currentColor";
    if (node.drawing) {
      const { width, height, ops } = node.drawing;
      const el = svg("svg", { width: node.imageSize.width, height: node.imageSize.height, viewBox: `0 0 ${width} ${height}` });
      for (const op of ops) {
        svg("path", op.kind === "fill" ? { d: shape(op.steps), fill: tint, "fill-opacity": op.alpha }
          : { d: shape(op.steps), fill: "none", stroke: tint, "stroke-opacity": op.alpha, "stroke-width": op.width, "stroke-linejoin": "round" }, el);
      }
      return el;
    }
    const size = (node.imageSize?.width ?? node.size) * 1.1;
    const solid = /^(moon|heart|drop|flame)\.fill$/.test(node.symbol);
    const el = svg("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: solid ? tint : "none", stroke: tint, "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round" });
    el.innerHTML = ICONS[node.symbol] ?? "";
    return el;
  }

  function text(node) {
    const el = document.createElement("p");
    el.textContent = node.value;
    const { size, weight } = node.font;
    Object.assign(el.style, { fontSize: `${size}px`, fontWeight: { regular: 400, medium: 500, semibold: 600, bold: 700 }[weight] ?? 400, color: color(node.textColor) });
    if (node.lineLimit === 1) {
      Object.assign(el.style, { whiteSpace: "nowrap", overflow: "hidden" });
      el.fit = { size, least: node.minimumScaleFactor };
    }
    return el;
  }

  function draw(node, parentAxis) {
    if (node.type === "spacer") {
      const el = document.createElement("i");
      el.style.flex = node.length === null ? "1 1 0" : `0 0 ${node.length}px`;
      return el;
    }
    if (node.type === "image") return image(node);
    if (node.type === "text") return text(node);
    const el = document.createElement("div");
    const vertical = node.type === "widget" || node.axis === "v";
    el.className = "node";
    Object.assign(el.style, {
      flexDirection: vertical ? "column" : "row",
      alignItems: node.progress ? "center" : vertical ? "flex-start" : { top: "flex-start", center: "center", bottom: "flex-end" }[node.align],
      borderRadius: node.cornerRadius ? `${node.cornerRadius}px` : "",
      background: node.backgroundGradient ? `linear-gradient(${node.backgroundGradient.colors.map(color)})` : node.backgroundColor ? color(node.backgroundColor) : "",
    });
    if (node.spacing) el.style.gap = `${node.spacing}px`;
    if (node.padding) el.style.padding = node.padding.map((n) => `${n}px`).join(" ").replace(/^(\S+) (\S+) (\S+) (\S+)$/, "$1 $4 $3 $2");
    if (node.size?.width > 0) el.style.width = `${node.size.width}px`;
    if (node.size?.height > 0) el.style.height = `${node.size.height}px`;
    if (!(node.size?.width > 0 || node.size?.height > 0)) el.classList.add("can");
    if (parentAxis) {
      const cross = parentAxis === "h" ? "v" : "h";
      if (grows(node, parentAxis)) el.style.flex = "1 1 0";
      if (grows(node, cross)) el.style.alignSelf = "stretch";
    }
    if (node.progress) {
      const { value, thickness, progressColor, trackColor } = node.progress;
      const side = node.size.width;
      const radius = (side - thickness) / 2;
      const length = 2 * Math.PI * radius;
      Object.assign(el.style, { position: "relative", justifyContent: "center" });
      const ring = svg("svg", { width: side, height: side, style: "position:absolute;inset:0;transform:rotate(-90deg)" });
      const circle = (stroke, more) => svg("circle", { cx: side / 2, cy: side / 2, r: radius, fill: "none", stroke, "stroke-width": thickness, ...more }, ring);
      circle(color(trackColor));
      if (value > 0) circle(color(progressColor), { "stroke-linecap": "round", "stroke-dasharray": `${(length * value) / 100} ${length}` });
      el.append(ring);
    }
    for (const child of node.children) el.append(draw(child, vertical ? "v" : "h"));
    return el;
  }
  return draw(root);
}

/** Shrinks single-line text that doesn't fit, as minimumScaleFactor does. Call once the widget is on the page. */
function fitText(element) {
  for (const p of element.querySelectorAll("p")) {
    if (p.fit && p.scrollWidth > p.clientWidth + 0.5) p.style.fontSize = `${p.fit.size * Math.max(p.fit.least, (p.clientWidth / p.scrollWidth) * 0.98)}px`;
  }
}
