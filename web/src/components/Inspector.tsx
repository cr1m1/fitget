// Settings for the whole widget, or for the selected block. Forms come from the block catalog,
// so a new block or option needs no code here.
import { blockById, type Design, HUES, hueOf, METRICS, metricById, type Option, optionsOf, rangeName, THEMES } from "../engine";
import { NO_COLOR, OPTION_NAMES, room } from "../../../src/engine/editor";
import type { Look } from "../render";

interface Props {
  design: Design; selected: number | null; look: Look;
  onName: (name: string) => void; onTheme: (theme: string) => void; onResize: (w: number, h: number) => void; onOption: (key: string, value: string | number | undefined, standard: unknown) => void;
  onDuplicate: () => void; onRemove: () => void; onDone: () => void;
}

function WidgetSettings({ design, onName, onTheme }: Props) {
  const note = design.theme === "auto" ? "Automatic follows light and dark mode." : design.theme === "glass" ? "Glass lets your wallpaper through. It needs iOS 27.2 or newer." : "";
  return (
    <section id="inspector" aria-label="Settings">
      <h2>Widget</h2>
      <label>Name
        <input id="name" maxLength={24} autoComplete="off" key={design.name} defaultValue={design.name}
          onBlur={(e) => { const name = e.target.value.trim() || "My widget"; if (name !== design.name) onName(name); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      </label>
      <fieldset>
        <legend>Theme</legend>
        <div className="themes">
          {Object.entries(THEMES).map(([id, t]) => (
            <button key={id} type="button" id={`theme-${id}`} aria-pressed={design.theme === id} onClick={() => { onTheme(id); }}>
              <i style={{ background: t.transparent ? "rgb(140 140 150 / .3)" : t.colors ? `linear-gradient(${t.colors.join()})` : "linear-gradient(90deg,#fff 50%,#191919 50%)" }} />
              {id === "auto" ? "Auto" : t.name}
            </button>
          ))}
        </div>
      </fieldset>
      {note && <p className="soft">{note}</p>}
    </section>
  );
}

export function Inspector(props: Props) {
  const { design, selected, look, onResize, onOption, onDuplicate, onRemove, onDone } = props;
  const it = selected === null ? undefined : design.items[selected];
  if (!it || selected === null) return <WidgetSettings {...props} />;
  const block = blockById(it.block);
  const o = optionsOf(it) as unknown as Record<string, string | number | undefined>;
  const metricId = typeof o.metric === "string" ? o.metric : undefined;
  const field = (key: string, option: Option) => {
    const label = OPTION_NAMES[key] ?? key;
    if (option.kind === "number" || option.kind === "goal") {
      const standard = option.value ?? (metricId ? metricById(metricId).goal : undefined);
      const metricUnit = metricId ? metricById(metricId).unit : "";
      const unit = option.kind === "number" ? option.unit : metricUnit === "duration" ? "minutes" : metricUnit;
      return (
        <label key={`${key}-${metricId ?? ""}`}>{unit ? `${label} (${unit})` : label}
          <input id={`o-${key}`} type="number" min={1} step="any" inputMode="decimal" defaultValue={o[key] ?? standard}
            onChange={(e) => { const n = Number(e.target.value); onOption(key, n > 0 ? n : undefined, standard); }} />
        </label>
      );
    }
    const entries: [string | number, string][] = option.kind === "metric" ? option.list.map((id) => [id, METRICS[id]?.name ?? id])
      : option.kind === "range" ? option.list.map((n) => [n, rangeName(n)]) : option.list.map((v) => [v, v]);
    return (
      <label key={key}>{label}
        <select id={`o-${key}`} value={String(o[key])} onChange={(e) => { onOption(key, entries[e.target.selectedIndex]?.[0], option.value); }}>
          {entries.map(([v, name]) => <option key={v} value={String(v)}>{name}</option>)}
        </select>
      </label>
    );
  };
  const standardHue = hueOf({ ...it, options: { ...it.options, color: undefined } });
  return (
    <section id="inspector" aria-label="Settings">
      <div className="title"><div><h2>{block.name}</h2><p className="soft">{block.about}</p></div><button type="button" id="done" className="small" onClick={onDone}>Done</button></div>
      {block.sizes.length > 1 && (
        <fieldset><legend>Size</legend>
          <div className="sizes">
            {block.sizes.map(([w, h]) => {
              const fits = room(design, w, h, it, selected) !== null;
              return (
                <button key={`${w}x${h}`} type="button" id={`size-${w}x${h}`} aria-label={`${w} by ${h} cells`} title={fits ? `${w} × ${h} cells` : "No room for this size"}
                  aria-pressed={it.w === w && it.h === h} disabled={!fits} onClick={() => { onResize(w, h); }} style={{ "--w": w } as React.CSSProperties}>
                  <span>{Array.from({ length: w * h }, (_, i) => <i key={i} />)}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      {Object.entries(block.options ?? {}).map(([key, option]) => field(key, option))}
      {!NO_COLOR.has(it.block) && (
        <fieldset><legend>Color</legend>
          <div className="hues">
            {Object.entries(HUES).map(([id, [light, dark]]) => (
              <button key={id} type="button" id={`hue-${id}`} aria-label={id} title={id} aria-pressed={hueOf(it) === id} style={{ background: look === "light" ? light : dark }} onClick={() => { onOption("color", id, standardHue); }} />
            ))}
          </div>
        </fieldset>
      )}
      <div className="row actions">
        <button type="button" id="duplicate" onClick={onDuplicate}>Duplicate</button>
        <button type="button" id="remove" className="danger" onClick={onRemove}>Remove</button>
      </div>
    </section>
  );
}
