import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./components/Icon";
import { DataDialog, SendDialog, SentDialog, SetupDialog } from "./components/Dialogs";
import { Inspector } from "./components/Inspector";
import { Library } from "./components/Library";
import { Segmented } from "./components/Segmented";
import { schemeFor, Stage } from "./components/Stage";
import { deviceById, DEVICES, type Look, LOOKS } from "./devices";
import * as edit from "../../src/engine/editor";
import { type Design, HealthData, type Item, PRESETS, sampleHistory, setScreen, SIZES, type SizeName, today } from "./engine";
import { sendDesign, type Status, status as fetchStatus } from "./server";

const memory = {
  read<T>(key: string, fallback: T): T { try { return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback; } catch { return fallback; } },
  write(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage can be off */ } },
};

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 600, height: 600 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height }); });
    observer.observe(el);
    return () => { observer.disconnect(); };
  }, []);
  return [ref, size] as const;
}

const sample = new HealthData(sampleHistory(today()), today());
const firstDesign = (): Design => edit.valid(memory.read("fitget.draft", null)) ?? edit.copy(PRESETS[0] ?? { name: "My widget", size: "large", theme: "auto", items: [] });

export function App() {
  const [history, setHistory] = useState(() => edit.startHistory(firstDesign()));
  const design = history.present;
  const [selected, setSelected] = useState<number | null>(null);
  const [target, setTarget] = useState<{ x: number; y: number } | null>(null);
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<"Blocks" | "Designs">("Blocks");
  const [group, setGroup] = useState("All");
  const [query, setQuery] = useState("");
  const [look, setLook] = useState<Look>(() => memory.read("fitget.look", "light"));
  const [deviceId, setDeviceId] = useState(() => memory.read("fitget.device", "iphone"));
  const [data, setData] = useState(sample);
  const [saved, setSaved] = useState<Design[]>(() => memory.read<unknown[]>("fitget.saved", []).flatMap((d) => edit.valid(d) ?? []));
  const [dialog, setDialog] = useState<"send" | "sent" | "data" | "setup" | null>(() => (location.search.includes("setup") ? "setup" : null));
  const [server, setServer] = useState<Status | null>(null);
  const [stageRef, room] = useSize<HTMLElement>();
  const device = deviceById(deviceId);
  setScreen(device.screen);

  const refresh = useCallback(() => { void fetchStatus().then(setServer); }, []);
  useEffect(refresh, [refresh]);
  useEffect(() => { memory.write("fitget.draft", design); }, [design]);

  /** Applies an edit, keeping it undoable, or shows why it can't happen. */
  const apply = (result: edit.Edit) => {
    if (result.design) {
      setHistory((h) => edit.commit(h, result.design));
      if (result.selected !== undefined) setSelected(result.selected);
    }
    setMessage(result.message ?? "");
  };
  const step = (move: (h: edit.History) => edit.History) => { setHistory(move); setSelected(null); setTarget(null); setMessage(""); };

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z" || (event.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName))) return;
      event.preventDefault();
      step(event.shiftKey ? edit.redo : edit.undo);
    };
    addEventListener("keydown", keys);
    return () => { removeEventListener("keydown", keys); };
  }, []);

  const save = () => {
    const same = (s: Design) => s.size === design.size && s.name.toLowerCase() === design.name.toLowerCase();
    const next = [...saved.filter((s) => !same(s)), design];
    setSaved(next);
    memory.write("fitget.saved", next);
  };
  const send = async () => {
    save();
    setDialog((await sendDesign(design)) ? "sent" : "send");
  };
  const open = (next: Design) => {
    apply({ design: edit.copy(next), selected: null });
    setTarget(null);
    if (innerWidth <= 1080) scrollTo({ top: 0 });
  };
  const add = (block: string, options?: Item["options"]) => { apply(edit.addBlock(design, block, target, options)); setTarget(null); };
  const scheme = schemeFor(design.theme, look);
  const signIn = server?.icloud ? (server.client ? <a className="button" id="signIn" href="/sign-in">Sign in with Google</a>
    : <button type="button" id="setUp" onClick={() => { setDialog("setup"); }}>Set up Google sign-in</button>) : null;

  const sizes = useMemo(() => (Object.keys(SIZES) as SizeName[]).map((s) => ({ id: s, name: s.charAt(0).toUpperCase() + s.slice(1) })), []);
  return (
    <>
      <header>
        <h1>fitget designer</h1>
        <input id="name" aria-label="Widget name" maxLength={24} autoComplete="off" key={design.name} defaultValue={design.name}
          onBlur={(e) => { const name = e.target.value.trim() || "My widget"; if (name !== design.name) apply({ design: { ...edit.copy(design), name } }); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        <Segmented id="widget" label="Widget size" value={design.size} options={sizes} onChange={(s) => { apply(edit.resizeWidget(design, s)); setTarget(null); }} />
        <div className="row push">
          <button type="button" id="undo" aria-label="Undo" disabled={!history.past.length} onClick={() => { step(edit.undo); }}><Icon name="undo" /></button>
          <button type="button" id="redo" aria-label="Redo" disabled={!history.future.length} onClick={() => { step(edit.redo); }}><Icon name="redo" /></button>
          <button type="button" id="save" disabled={!design.items.length} onClick={() => { save(); setMessage(`Saved. Find "${design.name}" under Designs.`); }}>Save</button>
          {signIn}
          <button type="button" id="send" className="main" disabled={!design.items.length} onClick={() => { void send(); }}>Send to iPhone</button>
        </div>
      </header>
      <main>
        <div ref={stageRef as React.RefObject<HTMLDivElement>} className="stage-room">
          <Stage design={design} data={data} device={device} look={look} selected={selected} target={target} message={message} room={room}
            onSelect={(i) => { setSelected(i); setTarget(null); setMessage(""); }}
            onTarget={(cell) => { setTarget(cell); setSelected(null); setTab("Blocks"); setMessage(cell ? "Pick a block to put here." : ""); }}
            onMove={(i, x, y) => { apply(edit.moveBlock(design, i, x, y)); }}
            onRemove={(i) => { apply(edit.removeBlock(design, i)); }} />
          <div className="preview-bar">
            <label>Preview on
              <select id="device" value={device.id} onChange={(e) => { setDeviceId(e.target.value); memory.write("fitget.device", e.target.value); }}>
                {DEVICES.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <Segmented id="look" label="Appearance" value={look} options={LOOKS} onChange={(l) => { setLook(l); memory.write("fitget.look", l); }} />
          </div>
        </div>
        <Inspector design={design} selected={selected} scheme={scheme}
          onTheme={(theme) => { apply({ design: { ...edit.copy(design), theme } }); }}
          onResize={(w, h) => { if (selected !== null) apply(edit.resizeBlock(design, selected, w, h)); }}
          onOption={(key, value, standard) => { if (selected !== null) apply(edit.setOption(design, selected, key, value, standard)); }}
          onDuplicate={() => { if (selected !== null) apply(edit.duplicateBlock(design, selected)); }}
          onRemove={() => { if (selected !== null) apply(edit.removeBlock(design, selected)); }}
          onDone={() => { setSelected(null); }} onPresets={() => { setTab("Designs"); }} />
        <Library tab={tab} group={group} query={query} look={look} data={data} saved={saved} size={design.size}
          onTab={setTab} onGroup={setGroup} onQuery={setQuery} onAdd={add} onOpen={open}
          onDelete={(d) => { const next = saved.filter((s) => !(s.name === d.name && s.size === d.size)); setSaved(next); memory.write("fitget.saved", next); }}
          dataNote={data === sample ? "Previews use a made-up year of data." : "Previews use your data, kept in this tab only."}
          dataLabel={data === sample ? "Use my data" : "Change data"} onData={() => { setDialog("data"); }} />
      </main>
      <SendDialog design={design} open={dialog === "send"} onClose={() => { setDialog(null); }} />
      <SentDialog design={design} open={dialog === "sent"} onClose={() => { setDialog(null); }} />
      <DataDialog open={dialog === "data"} usingSample={data === sample} onClose={() => { setDialog(null); }}
        onData={(d) => { setData(d); setDialog(null); }} onSample={() => { setData(sample); setDialog(null); }} />
      <SetupDialog open={dialog === "setup"} onClose={() => { setDialog(null); }} onReady={refresh} />
    </>
  );
}
