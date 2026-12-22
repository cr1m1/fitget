// Settings for the whole widget, or for the selected block. Forms come from the block catalog,
// so a new block or option needs no code here.
import { blockById, type Design, HUES, hueOf, METRICS, metricById, type Option, optionsOf, rangeName, THEMES } from "../engine";
import { room } from "../editor";
import type { Scheme } from "../render";
import { Segmented } from "./Segmented";

const NAMES: Partial<Record<string, string>> = { metric: "Shows", second: "Second", third: "Third", other: "Against", when: "Compare", range: "Period", goal: "Daily goal", set: "Metrics" };
const NO_COLOR = new Set(["rings", "table", "changes", "updated"]);

interface Props {
  design: Design; selected: number | null; scheme: Scheme;
  onTheme: (theme: string) => void; onResize: (w: number, h: number) => void; onOption: (key: string, value: string | number | undefined, standard: unknown) => void;
  onDuplicate: () => void; onRemove: () => void; onDone: () => void; onPresets: () => void;
}

export function Inspector({ design, selected, scheme, onTheme, onResize, onOption, onDuplicate, onRemove, onDone, onPresets }: Props) {
  const it = selected === null ? undefined : design.items[selected];
  if (!it || selected === null) {
    const theme = THEMES[design.theme];
    return (
      <section id="inspector" aria-label="Settings">
        <div>
          <h2>Whole widget</h2>
          <p className="soft">{theme?.name ?? "Automatic"} theme. {design.theme === "glass" ? "Clear needs iOS 27.2 or newer. " : ""}Select a block to change it, or drag it to move it.</p>
        </div>
        <fieldset>
          <legend>Theme</legend>
          <div className="swatches">
            {Object.entries(THEMES).map(([id, t]) => (
              <button key={id} type="button" id={`theme-${id}`} title={t.name} aria-label={t.name} aria-pressed={design.theme === id} onClick={() => { onTheme(id); }}
                style={{ background: t.transparent ? "linear-gradient(135deg,var(--stage) 50%,var(--sun) 50%)" : t.colors ? t.colors[0] : "linear-gradient(90deg,#fff 50%,#191919 50%)", outline: t.transparent ? undefined : "1px solid var(--line)" }} />
            ))}
          </div>
        </fieldset>
        {!design.items.length && <button type="button" id="toDesigns" onClick={onPresets}>Start from a ready-made design</button>}
      </section>
    );
  }
  const block = blockById(it.block);
  const o = optionsOf(it) as unknown as Record<string, string | number | undefined>;
  const metricId = typeof o.metric === "string" ? o.metric : undefined;
  const field = (key: string, option: Option) => {
    const label = NAMES[key] ?? key;
    const set = (value: string | number | undefined) => { onOption(key, value, option.value); };
    if (option.kind === "number" || option.kind === "goal") {
      const standard = option.value ?? (metricId ? metricById(metricId).goal : undefined);
      const metricUnit = metricId ? metricById(metricId).unit : "";
      const unit = option.kind === "number" ? option.unit : metricUnit === "duration" ? "minutes" : metricUnit;
      return (
        <label key={key}>{unit ? `${label} (${unit})` : label}
          <input id={`o-${key}`} type="number" min={1} step="any" inputMode="decimal" defaultValue={o[key] ?? standard}
            onChange={(e) => { const n = Number(e.target.value); onOption(key, n > 0 ? n : undefined, standard); }} />
        </label>
      );
    }
    const entries: [string | number, string][] = option.kind === "metric" ? option.list.map((id) => [id, METRICS[id]?.name ?? id])
      : option.kind === "range" ? option.list.map((n) => [n, rangeName(n)]) : option.list.map((v) => [v, v]);
    return (
      <label key={key}>{label}
        <select id={`o-${key}`} value={String(o[key])} onChange={(e) => { set(entries[e.target.selectedIndex]?.[0]); }}>
          {entries.map(([v, name]) => <option key={v} value={String(v)}>{name}</option>)}
        </select>
      </label>
    );
  };
  const standardHue = hueOf({ ...it, options: { ...it.options, color: undefined } });
  return (
    <section id="inspector" aria-label="Settings">
      <div><h2>{block.name}</h2><p className="soft">{block.about}</p></div>
      <div id="options">
        {block.sizes.length > 1 && (
          <fieldset><legend>Size</legend>
            <Segmented id="size" label="Block size" value={`${it.w}x${it.h}`} onChange={(v) => { const [w = 1, h = 1] = v.split("x").map(Number); onResize(w, h); }}
              options={block.sizes.map(([w, h]) => ({ id: `${w}x${h}`, name: `${w}×${h}`, disabled: !room(design, w, h, it, selected) }))} />
          </fieldset>
        )}
        {Object.entries(block.options ?? {}).map(([key, option]) => field(key, option))}
        {!NO_COLOR.has(it.block) && (
          <fieldset><legend>Color</legend>
            <div className="swatches">
              {Object.entries(HUES).map(([id, [light, dark]]) => (
                <button key={id} type="button" id={`hue-${id}`} aria-label={id} aria-pressed={hueOf(it) === id} style={{ background: scheme === "dark" ? dark : light }} onClick={() => { onOption("color", id, standardHue); }} />
              ))}
            </div>
          </fieldset>
        )}
      </div>
      <div className="row">
        <button type="button" id="duplicate" onClick={onDuplicate}>Duplicate</button>
        <button type="button" id="remove" onClick={onRemove}>Remove</button>
        <button type="button" id="done" onClick={onDone}>Done</button>
      </div>
    </section>
  );
}
