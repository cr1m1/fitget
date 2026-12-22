// The widget on a Home Screen or desktop scene, with a layer of controls on top: an empty-cell button for
// every free cell and a hit area for every block, which selects on click, drags to move and takes arrow keys.
import { type KeyboardEvent, type PointerEvent, useMemo, useRef, useState } from "react";
import type { Device, Look } from "../devices";
import { areaSize, blockById, type Design, drawDesign, GAP, type HealthData, PADDING, SIZES, THEMES, type WidgetNode, widgetSize } from "../engine";
import { copy, fits } from "../../../src/engine/editor";
import type { Scheme } from "../render";
import { WidgetView } from "./WidgetView";

interface Props {
  design: Design; data: HealthData; device: Device; look: Look; selected: number | null; target: { x: number; y: number } | null; message: string;
  room: { width: number; height: number };
  onSelect: (index: number | null) => void; onTarget: (cell: { x: number; y: number } | null) => void;
  onMove: (index: number, x: number, y: number) => void; onRemove: (index: number) => void;
}

export const schemeFor = (theme: string, look: Look): Scheme => {
  const mode = THEMES[theme]?.mode ?? "auto";
  return mode === "auto" ? (look === "dark" ? "dark" : "light") : mode;
};

export function Stage({ design, data, device, look, selected, target, message, room, onSelect, onTarget, onMove, onRemove }: Props) {
  const frame = device.mac?.[design.size] ?? widgetSize(design.size);
  const [width, height] = frame;
  const scale = Math.min(1.7, (room.width - 32) / width, Math.max(200, room.height - 110) / height);
  const scheme = schemeFor(design.theme, look);
  const tree = useMemo(() => drawDesign(copy(design), data, frame) as unknown as WidgetNode, [design, data, frame]);
  const one = areaSize(design.size, { w: 1, h: 1 }, frame);
  const origin = (x: number, y: number) => [PADDING + x * (one.width + GAP), PADDING + y * (one.height + GAP)] as const;
  const { cols, rows } = SIZES[design.size];
  const drag = useRef<{ index: number; x: number; y: number; moved: boolean } | null>(null);
  const [offset, setOffset] = useState<{ index: number; dx: number; dy: number } | null>(null);

  const place = (x: number, y: number, w: number, h: number) => {
    const [left, top] = origin(x, y);
    const size = areaSize(design.size, { w, h }, frame);
    return { left, top, width: size.width, height: size.height };
  };

  const down = (index: number) => (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { index, x: event.clientX, y: event.clientY, moved: false };
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const [dx, dy] = [(event.clientX - d.x) / scale, (event.clientY - d.y) / scale];
    if (!d.moved && Math.hypot(dx, dy) < 6) return;
    d.moved = true;
    setOffset({ index: d.index, dx, dy });
  };
  const up = (event: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    setOffset(null);
    if (!d?.moved || event.type === "pointercancel") return;
    const it = design.items[d.index];
    if (!it) return;
    const x = it.x + Math.round((event.clientX - d.x) / scale / (one.width + GAP));
    const y = it.y + Math.round((event.clientY - d.y) / scale / (one.height + GAP));
    // Swallow the click that follows a drag, so it doesn't toggle the selection.
    const button = event.currentTarget;
    button.dataset.dragged = "1";
    setTimeout(() => { delete button.dataset.dragged; });
    onMove(d.index, x, y);
  };
  const keys = (index: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const it = design.items[index];
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Partial<Record<string, [number, number]>>)[event.key];
    if (by && it) { event.preventDefault(); onMove(index, it.x + by[0], it.y + by[1]); }
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); onRemove(index); }
  };

  const cells = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!fits(design, { x, y, w: 1, h: 1 })) continue;
    const on = target?.x === x && target.y === y;
    cells.push(
      <button key={`${x}-${y}`} type="button" id={`cell-${x}-${y}`} className={on ? "cell on" : "cell"} aria-pressed={on}
        aria-label={`Empty cell, column ${x + 1}, row ${y + 1}`} style={place(x, y, 1, 1)} onClick={() => { onTarget(on ? null : { x, y }); }}>+</button>,
    );
  }

  return (
    <section id="stage" aria-label="Widget" data-device={device.id} data-look={look}>
      <div className="scene" aria-hidden="true" />
      <div id="canvas" className={look === "tinted" ? "tinted" : ""}>
        <WidgetView tree={tree} width={width} height={height} scale={scale} scheme={scheme} theme={design.theme} />
        <div className="layer" style={{ width, height, transform: `scale(${scale})`, color: scheme === "dark" ? "#fff" : "#161616" }}>
          {cells}
          {design.items.map((it, index) => {
            const shift = offset?.index === index ? { transform: `translate(${offset.dx}px,${offset.dy}px)`, background: "rgb(255 106 72 / .4)", cursor: "grabbing", zIndex: 3 } : {};
            return (
              <button key={index} type="button" id={`block-${index}`} className="hit" aria-pressed={index === selected}
                aria-label={`${blockById(it.block).name}, column ${it.x + 1}, row ${it.y + 1}. Arrow keys move it, Delete removes it.`}
                style={{ ...place(it.x, it.y, it.w, it.h), ...shift }}
                onClick={(event) => { if (!event.currentTarget.dataset.dragged) onSelect(selected === index ? null : index); }}
                onKeyDown={keys(index)} onPointerDown={down(index)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            );
          })}
        </div>
      </div>
      <p id="status" role="status">{message && <span>{message}</span>}</p>
      <p className="frame-note">{device.name}, {width} × {height} points</p>
    </section>
  );
}
