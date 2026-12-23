import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DataDialog, SendDialog, SetupDialog } from "./components/Dialogs";
import { Icon } from "./components/Icon";
import { Inspector } from "./components/Inspector";
import { Library, type Tab } from "./components/Library";
import { type Notice, NoticeBar } from "./components/Notice";
import { Segmented } from "./components/Segmented";
import { type Mode, MODES, Stage } from "./components/Stage";
import * as edit from "../../src/engine/editor";
import { type Design, HealthData, type Item, PRESETS, sampleHistory, SIZES, type SizeName, today } from "./engine";
import { type Look, LOOKS } from "./render";
import { type Delivery, sendDesign, type Status, status as fetchStatus } from "./server";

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
const firstDesign = (): Design => edit.valid(memory.read("fitget.draft", null)) ?? edit.copy(PRESETS.find((d) => d.size === "large") ?? { name: "My widget", size: "large", theme: "auto", items: [] });
const sizes = (Object.keys(SIZES) as SizeName[]).map((s) => ({ id: s, name: s.charAt(0).toUpperCase() + s.slice(1) }));
const sameDesign = (a: Design, b: Design) => a.size === b.size && a.name.toLowerCase() === b.name.toLowerCase();

export function App() {
  const [history, setHistory] = useState(() => edit.startHistory(firstDesign()));
  const design = history.present;
  const [selected, setSelected] = useState<number | null>(null);
  const [target, setTarget] = useState<{ x: number; y: number } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [tab, setTab] = useState<Tab>("Designs");
  const [mode, setMode] = useState<Mode>("edit");
  const [look, setLook] = useState<Look>(() => memory.read("fitget.look", "light"));
  const [data, setData] = useState(sample);
  const [saved, setSaved] = useState<Design[]>(() => memory.read<unknown[]>("fitget.saved", []).flatMap((d) => edit.valid(d) ?? []));
  const [dialog, setDialog] = useState<"data" | "setup" | null>(() => (location.search.includes("setup") ? "setup" : null));
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [server, setServer] = useState<Status | null>(null);
  const [stageRef, room] = useSize<HTMLDivElement>();

  const refresh = useCallback(() => { void fetchStatus().then(setServer); }, []);
  useEffect(refresh, [refresh]);
  useEffect(() => { memory.write("fitget.draft", design); }, [design]);
  const closeNotice = useCallback(() => { setNotice(null); }, []);

  const step = useCallback((move: (h: edit.History) => edit.History) => { setHistory(move); setSelected(null); setTarget(null); setNotice(null); }, []);
  /** Applies an edit, keeping it undoable, or says why it can't happen. */
  const apply = (result: edit.Edit) => {
    if (result.design) {
      setHistory((h) => edit.commit(h, result.design));
      if (result.selected !== undefined) setSelected(result.selected);
    }
    setNotice(result.message ? { text: result.message, ...(result.design ? { kind: "news", undo: () => { step(edit.undo); } } : { kind: "problem" }) } : null);
  };

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z" || (event.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName))) return;
      event.preventDefault();
      step(event.shiftKey ? edit.redo : edit.undo);
    };
    addEventListener("keydown", keys);
    return () => { removeEventListener("keydown", keys); };
  }, [step]);

  const keep = useCallback((next: Design[]) => { setSaved(next); memory.write("fitget.saved", next); }, []);
  const save = () => { keep([...saved.filter((s) => !sameDesign(s, design)), design]); };
  const send = async () => {
    save();
    setDelivery(await sendDesign(design));
  };
  const open = useCallback((next: Design) => {
    setHistory((h) => edit.commit(h, edit.copy(next)));
    setSelected(null); setTarget(null); setNotice(null);
    if (innerWidth <= 1080) scrollTo({ top: 0 });
  }, []);
  const forget = useCallback((gone: Design) => {
    keep(saved.filter((s) => !sameDesign(s, gone)));
    setNotice({ text: `Deleted "${gone.name}".`, kind: "news", undo: () => { keep(saved); setNotice(null); } });
  }, [saved, keep]);
  const add = (block: string, options?: Item["options"]) => { setMode("edit"); apply(edit.addBlock(design, block, target, options)); setTarget(null); };

  const isSaved = useMemo(() => saved.some((s) => JSON.stringify(s) === JSON.stringify(design)), [saved, design]);
  const signIn = server?.icloud ? (server.client ? <a className="button small" id="signIn" href="/sign-in">Sign in with Google</a>
    : <button type="button" className="small" id="setUp" onClick={() => { setDelivery(null); setDialog("setup"); }}>Connect Google</button>) : null;
  const footer = (
    <>
      <div className="source"><Icon name="heart" />
        <p id="dataNote"><b>{data === sample ? "Sample data" : "Your data"}</b>{data === sample ? "Made-up numbers" : "Kept in this tab only"}</p>
        <button type="button" className="small" id="data" onClick={() => { setDialog("data"); }}>{data === sample ? "Use mine" : "Change"}</button></div>
      {signIn && <div className="source"><Icon name="phone" /><p><b>Your numbers</b>For your iPhone</p>{signIn}</div>}
    </>
  );

  return (
    <>
      <header>
        <h1><img src="/icon.svg" alt="" />{design.name}<small>{isSaved ? "Saved" : "Not saved"}</small></h1>
        <Segmented id="widget" label="Widget size" value={design.size} options={sizes} onChange={(s) => { if (s !== design.size) { setTarget(null); apply(edit.resizeWidget(design, s)); } }} />
        <div className="row push">
          <button type="button" id="undo" className="plain" aria-label="Undo" title="Undo" disabled={!history.past.length} onClick={() => { step(edit.undo); }}><Icon name="undo" /></button>
          <button type="button" id="redo" className="plain" aria-label="Redo" title="Redo" disabled={!history.future.length} onClick={() => { step(edit.redo); }}><Icon name="redo" /></button>
          <button type="button" id="save" disabled={!design.items.length} onClick={() => { save(); setNotice({ text: "Saved to My designs.", kind: "news" }); }}>Save</button>
          <button type="button" id="send" className="main" disabled={!design.items.length} onClick={() => { void send(); }}><Icon name="phone" /> Send to iPhone</button>
        </div>
      </header>
      <main>
        <Library tab={tab} look={look} data={data} saved={saved} design={design} picking={target !== null} onTab={setTab} onAdd={add} onOpen={open} onDelete={forget}
          onEmpty={(size) => { open({ name: "My widget", size, theme: "auto", items: [] }); setMode("edit"); setTab("Blocks"); }} footer={footer} />
        <div className="middle">
          <div ref={stageRef} className="stage-room">
            <Stage design={design} data={data} mode={mode} look={look} selected={selected} target={target} room={room}
              onSelect={(i) => { setSelected(i); setTarget(null); setNotice(null); }}
              onTarget={(cell) => { setTarget(cell); setSelected(null); if (cell) setTab("Blocks"); }}
              onMove={(i, x, y) => { apply(edit.moveBlock(design, i, x, y)); }}
              onRemove={(i) => { apply(edit.removeBlock(design, i)); }}>
              <NoticeBar notice={notice} onClose={closeNotice} />
            </Stage>
          </div>
          <div className="stage-bar">
            <Segmented id="mode" label="Show" value={mode} options={MODES} onChange={setMode} />
            <Segmented id="look" label="Appearance" value={look} options={LOOKS} onChange={(l) => { setLook(l); memory.write("fitget.look", l); }} />
          </div>
        </div>
        <Inspector design={design} selected={selected} look={look}
          onName={(name) => { apply({ design: { ...edit.copy(design), name } }); }}
          onTheme={(theme) => { apply({ design: { ...edit.copy(design), theme } }); }}
          onResize={(w, h) => { if (selected !== null) apply(edit.resizeBlock(design, selected, w, h)); }}
          onOption={(key, value, standard) => { if (selected !== null) apply(edit.setOption(design, selected, key, value, standard)); }}
          onDuplicate={() => { if (selected !== null) apply(edit.duplicateBlock(design, selected)); }}
          onRemove={() => { if (selected !== null) apply(edit.removeBlock(design, selected)); }}
          onDone={() => { setSelected(null); }} />
      </main>
      <SendDialog design={design} delivery={delivery} signIn={signIn && <div className="callout"><p>To show your numbers, the widget needs your Google sign-in. Skip this if your iPhone already shows them.</p>{signIn}</div>}
        onRetry={() => { void send(); }} onClose={() => { setDelivery(null); }} />
      <DataDialog open={dialog === "data"} usingSample={data === sample} onClose={() => { setDialog(null); }}
        onData={(d) => { setData(d); setDialog(null); }} onSample={() => { setData(sample); setDialog(null); }} />
      <SetupDialog open={dialog === "setup"} onClose={() => { setDialog(null); }} onReady={refresh} />
    </>
  );
}
