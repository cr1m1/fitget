// The widget in place, at its true size next to everything around it. Each scene is laid out in the device's
// own points and scaled as one, so what looks small here is small on the device.
import type { ReactNode } from "react";
import type { SizeName } from "../engine";
import type { Look } from "../render";
import { Icon } from "./Icon";

interface Props { size: SizeName; look: Look; room: { width: number; height: number }; frame: [number, number]; children: ReactNode }

const HUES = ["#34c759", "#8e8e93", "#30b0c7", "#ff2d55", "#007aff", "#ff3b30", "#32ade6", "#ff9500", "#a2845e", "#5856d6", "#af52de", "#00c7be"];
const ICONS = ["moon", "eye.fill", "map.fill", "sparkles", "leaf.fill", "bed.double.fill", "sunrise.fill", "gauge.with.needle", "carrot.fill", "cup.and.saucer.fill", "dumbbell.fill", "drop.fill"];

/** A made-up app, so the widget has neighbours that follow the appearance too. */
function App({ index, left, top, side }: { index: number; left: number; top: number; side: number }) {
  const hue = HUES[index % HUES.length] ?? "#888";
  return <span className="app" style={{ left, top, width: side, height: side, "--hue": hue } as React.CSSProperties}><Icon symbol={ICONS[index % ICONS.length] ?? "moon"} /></span>;
}

const [EDGE, TOP, APP, DOWN] = [32, 78, 64, 98];
const ACROSS = (338 - APP) / 3;

/** An iPhone's Home Screen, 402 × 874 points. */
export function PhoneScene({ size, look, room, frame, children }: Props) {
  const scale = Math.min(1, (room.height - 40) / 894, (room.width - 40) / 422);
  const taken = { small: [2, 2], medium: [4, 2], large: [4, 4] }[size] as [number, number];
  const free = Array.from({ length: 24 }, (_, i) => [i % 4, Math.floor(i / 4)] as const).filter(([x, y]) => x >= taken[0] || y >= taken[1]);
  return (
    <div className="scene" style={{ width: 422 * scale, height: 894 * scale }}>
      <div className="phone" data-look={look} style={{ transform: `scale(${scale})` }} role="img" aria-label="The widget on an iPhone's Home Screen">
        <div className="wallpaper" />
        <b className="time">9:41</b><i className="island" />
        <div style={{ position: "absolute", left: EDGE, top: TOP }}>{children}</div>
        <span className="caption" style={{ left: EDGE, top: TOP + frame[1] + 4, width: frame[0] }}>Scriptable</span>
        {free.map(([x, y]) => <App key={`${x}-${y}`} index={y * 4 + x} side={APP} left={EDGE + x * ACROSS} top={TOP + y * DOWN} />)}
        <div className="dock">{[0, 1, 2, 3].map((i) => <App key={i} index={i + 24} side={APP} left={EDGE - 14 + i * ACROSS} top={15} />)}</div>
      </div>
    </div>
  );
}

/** The corner of a Mac's desktop where widgets go, 980 × 640 points. */
export function DesktopScene({ look, room, children }: Props) {
  const scale = Math.min(1.4, (room.width - 40) / 980, (room.height - 40) / 640);
  return (
    <div className="scene" style={{ width: 980 * scale, height: 640 * scale }}>
      <div className="desktop" data-look={look} style={{ transform: `scale(${scale})` }} role="img" aria-label="The widget on a Mac's desktop">
        <div className="wallpaper" />
        <div className="menubar"><b>Finder</b><span>File</span><span>Edit</span><span>View</span><span>Go</span><span className="push">9:41</span></div>
        <div style={{ position: "absolute", left: 20, top: 50 }}>{children}</div>
        <div className="window"><p><i /><i /><i /></p>{Array.from({ length: 8 }, (_, i) => <span key={i} style={{ width: i % 3 === 2 ? 280 : 450 }} />)}</div>
        <div className="dock">{Array.from({ length: 9 }, (_, i) => <App key={i} index={i + 3} side={48} left={8 + i * 58} top={8} />)}</div>
      </div>
    </div>
  );
}
