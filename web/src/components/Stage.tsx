// The middle of the page: the widget to edit, or in place on an iPhone or a Mac. While editing, a layer of
// controls lies on top: a button for every empty cell and a hit area for every block, which selects on click,
// drags to move and takes arrow keys.
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { areaSize, blockById, type Design, drawDesign, GAP, type HealthData, MAC_FRAMES, PADDING, SIZES, THEMES, type WidgetNode, widgetSize } from "../engine";
import { copy, fits } from "../../../src/engine/editor";
import type { Look } from "../render";
import { DesktopScene, PhoneScene } from "./Scenes";
import { WidgetView } from "./WidgetView";

export type Mode = "edit" | "iphone" | "mac";
export const MODES: { id: Mode; name: string }[] = [{ id: "edit", name: "Edit" }, { id: "iphone", name: "On iPhone" }, { id: "mac", name: "On Mac" }];

interface Cell { x: number; y: number }
interface Props {
  design: Design; data: HealthData; mode: Mode; look: Look; selected: number | null; target: Cell | null;
  room: { width: number; height: number }; children: ReactNode;
  onSelect: (index: number | null) => void; onTarget: (cell: Cell | null) => void;
  onMove: (index: number, x: number, y: number) => void; onRemove: (index: number) => void;
}

export function Stage({ design, data, mode, look, room, children, ...rest }: Props) {
  const frame = mode === "mac" ? MAC_FRAMES[design.size] : widgetSize(design.size);
  const [width, height] = frame;
  const tree = useMemo(() => drawDesign(copy(design), data, [width, height]) as unknown as WidgetNode, [design, data, width, height]);
  const view = (scale: number) => <WidgetView tree={tree} width={width} height={height} scale={scale} look={look} theme={design.theme} corner={mode === "mac" ? 22 : 26} />;
  return (
    <section id="stage" aria-label="Widget" data-mode={mode} data-look={look}>
      {children}
      {mode === "iphone" ? <PhoneScene size={design.size} look={look} room={room} frame={frame}>{view(1)}</PhoneScene>
        : mode === "mac" ? <DesktopScene size={design.size} look={look} room={room} frame={frame}>{view(1)}</DesktopScene>
        : <EditCanvas design={design} look={look} room={room} frame={frame} view={view} {...rest} />}
    </section>
  );
}

function EditCanvas({ design, look, room, frame, view, selected, target, onSelect, onTarget, onMove, onRemove }:
  Omit<Props, "data" | "mode" | "children"> & { frame: [number, number]; view: (scale: number) => ReactNode }) {
  const [width, height] = frame;
  const scale = Math.max(0.4, Math.min(2.1, (room.width - 48) / width, (room.height - (room.height < 500 ? 64 : 110)) / height));
  const one = areaSize(design.size, { w: 1, h: 1 }, frame);
  const { cols, rows } = SIZES[design.size];
  const drag = useRef<{ index: number; x: number; y: number; moved: boolean } | null>(null);
  const [offset, setOffset] = useState<{ index: number; dx: number; dy: number } | null>(null);

  const place = (x: number, y: number, w: number, h: number) => {
    const size = areaSize(design.size, { w, h }, frame);
    return { left: PADDING + x * (one.width + GAP), top: PADDING + y * (one.height + GAP), width: size.width, height: size.height };
  };
  /** The cell a block dragged this far would land on, kept inside the widget. */
  const landing = ({ index, dx, dy }: { index: number; dx: number; dy: number }) => {
    const it = design.items[index];
    if (!it) return null;
    const within = (at: number, most: number) => Math.min(Math.max(at, 0), most);
    return { ...it, x: within(it.x + Math.round(dx / (one.width + GAP)), cols - it.w), y: within(it.y + Math.round(dy / (one.height + GAP)), rows - it.h) };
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
    const to = landing({ index: d.index, dx: (event.clientX - d.x) / scale, dy: (event.clientY - d.y) / scale });
    // Swallow the click that follows a drag, so it doesn't toggle the selection.
    const button = event.currentTarget;
    button.dataset.dragged = "1";
    setTimeout(() => { delete button.dataset.dragged; });
    if (to) onMove(d.index, to.x, to.y);
  };
  const keys = (index: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const it = design.items[index];
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Partial<Record<string, [number, number]>>)[event.key];
    if (by && it) { event.preventDefault(); onMove(index, it.x + by[0], it.y + by[1]); }
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); onRemove(index); }
    if (event.key === "Escape") onSelect(null);
  };

  const cells = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!fits(design, { x, y, w: 1, h: 1 })) continue;
    const on = target?.x === x && target.y === y;
    cells.push(
      <button key={`${x}-${y}`} type="button" id={`cell-${x}-${y}`} className="cell" aria-pressed={on}
        aria-label={`Empty cell, column ${x + 1}, row ${y + 1}`} style={place(x, y, 1, 1)} onClick={() => { onTarget(on ? null : { x, y }); }}>+</button>,
    );
  }
  const mode = THEMES[design.theme]?.mode ?? "auto";
  const dark = look === "tinted" || (mode === "auto" ? look === "dark" : mode === "dark");
  const drop = offset && landing(offset);
  const hint = target ? "Now pick a block from the library" : !design.items.length ? "Click a + to add your first block"
    : selected !== null ? "Drag to move it, or use the arrow keys" : "Click a block to change it";

  return (
    <div className="edit">
      <div id="canvas" style={{ "--corner": `${26 * scale}px` } as CSSProperties}>
        {view(scale)}
        <div className="layer" style={{ width, height, transform: `scale(${scale})`, color: dark ? "#fff" : "#161616" }}>
          {cells}
          {drop && <i className="drop-here" style={place(drop.x, drop.y, drop.w, drop.h)} />}
          {design.items.map((it, index) => {
            const shift = offset?.index === index ? { transform: `translate(${offset.dx}px,${offset.dy}px)` } : {};
            return (
              <button key={index} type="button" id={`block-${index}`} className={offset?.index === index ? "hit dragging" : "hit"} aria-pressed={index === selected}
                aria-label={`${blockById(it.block).name}, column ${it.x + 1}, row ${it.y + 1}. Arrow keys move it, Delete removes it.`}
                style={{ ...place(it.x, it.y, it.w, it.h), ...shift }}
                onClick={(event) => { if (!event.currentTarget.dataset.dragged) onSelect(selected === index ? null : index); }}
                onKeyDown={keys(index)} onPointerDown={down(index)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            );
          })}
        </div>
      </div>
      <p id="hint">{hint}</p>
    </div>
  );
}
