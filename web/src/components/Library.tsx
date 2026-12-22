// Blocks to add and designs to open. Previews draw with the data the designer is showing.
import { memo, useMemo } from "react";
import { areaSize, BLOCKS, type Design, drawBlock, drawDesign, type HealthData, type Item, METRICS, PRESETS, type WidgetNode, widgetSize } from "../engine";
import { blockGroups, copy, plainText } from "../../../src/engine/editor";
import type { Scheme } from "../render";
import { schemeFor } from "./Stage";
import { WidgetView } from "./WidgetView";
import type { Look } from "../devices";

const THUMB = { width: 150, height: 90 };

interface Props {
  tab: "Blocks" | "Designs"; group: string; query: string; look: Look; data: HealthData; saved: Design[]; size: Design["size"];
  onTab: (tab: "Blocks" | "Designs") => void; onGroup: (group: string) => void; onQuery: (query: string) => void;
  onAdd: (block: string, options?: Item["options"]) => void; onOpen: (design: Design) => void; onDelete: (design: Design) => void;
  dataNote: string; onData: () => void; dataLabel: string;
}

/** One block on its own, at its natural size. */
function blockTree(item: Item, data: HealthData): { tree: WidgetNode; width: number; height: number } {
  const size = areaSize("large", item);
  const widget = drawDesign({ name: "", size: "large", theme: "auto", items: [] }, data) as unknown as { addStack(): { size: unknown } };
  const box = widget.addStack();
  box.size = size;
  drawBlock(box as never, item, data);
  return { tree: box as unknown as WidgetNode, width: size.width, height: size.height };
}

const Card = memo(function Card({ name, about, tree, width, height, scheme, theme, onClick, stage }: {
  name: string; about: string; tree: WidgetNode; width: number; height: number; scheme: Scheme; theme: string; onClick: () => void; stage: boolean;
}) {
  const scale = Math.min(1, (THUMB.width - 16) / width, THUMB.height / height);
  return (
    <button type="button" className="card" data-name={name} onClick={onClick}>
      <span className="thumb" style={stage ? { background: "var(--stage)" } : { background: scheme === "dark" ? "#191919" : "#fff", border: "1px solid var(--line)" }}>
        <WidgetView tree={tree} width={width} height={height} scale={scale} scheme={scheme} theme={theme} flat={!stage} />
      </span>
      {name}<small>{about}</small>
    </button>
  );
});

export function Library(props: Props) {
  const { tab, group, query, look, data, saved } = props;
  const scheme: Scheme = look === "dark" ? "dark" : "light";
  const words = plainText(query.trim());
  const blocks = useMemo(() => Object.entries(BLOCKS).filter(([, b]) => {
    const text = `${b.name} ${b.about} ${b.group} ${(b.options?.metric?.list ?? []).map((id) => METRICS[String(id)]?.name ?? "").join(" ")}`;
    return (group === "All" || b.group === group) && plainText(text).includes(words);
  }).map(([id, block]) => {
    const [w, h] = block.sizes.find((s) => s.join() === "2,2") ?? block.sizes[0] ?? [1, 1];
    const metric = block.options?.metric;
    const match = words && metric?.kind === "metric" ? metric.list.find((m) => plainText(METRICS[m]?.name ?? "").includes(words)) : undefined;
    const options = match && metric?.kind === "metric" && match !== metric.value ? { metric: match } : undefined;
    const item: Item = { block: id, x: 0, y: 0, w, h, ...(options && { options }) };
    return { id, block, options, ...blockTree(item, data) };
  }), [group, words, data]);

  const design = (preset: Design) => {
    const [width, height] = widgetSize(preset.size);
    return { tree: drawDesign(copy(preset), data) as unknown as WidgetNode, width, height };
  };
  const label = (d: Design) => `${d.size.charAt(0).toUpperCase()}${d.size.slice(1)}, ${d.items.length} ${d.items.length === 1 ? "block" : "blocks"}`;

  return (
    <section id="library" aria-label="Library">
      <div className="seg" role="group" aria-label="Library">
        {(["Blocks", "Designs"] as const).map((name) => <button key={name} type="button" id={`tab-${name}`} aria-pressed={tab === name} onClick={() => { props.onTab(name); }}>{name}</button>)}
      </div>
      {tab === "Blocks" ? (
        <>
          <input id="search" type="search" placeholder="Search blocks" aria-label="Search blocks" value={query} onChange={(e) => { props.onQuery(e.target.value); }} />
          <div className="row" id="groups" role="group" aria-label="Block groups">
            {blockGroups().map((name) => <button key={name} type="button" id={`group-${name.replace(" ", "-")}`} aria-pressed={group === name} onClick={() => { props.onGroup(name); }}>{name}</button>)}
          </div>
          <div id="cards">
            {blocks.map(({ id, block, options, tree, width, height }) => (
              <Card key={id} name={block.name} about={block.about} tree={tree} width={width} height={height} scheme={scheme} theme="auto" stage={false} onClick={() => { props.onAdd(id, options); }} />
            ))}
            {!blocks.length && <p className="soft wide">Nothing matches. Try sleep, HRV, water or trend.</p>}
          </div>
        </>
      ) : (
        <div id="cards">
          {saved.length > 0 && <h2 className="wide">Saved in this browser</h2>}
          {saved.map((d) => (
            <div key={`${d.size}-${d.name}`}>
              <Card name={d.name} about={label(d)} {...design(d)} scheme={schemeFor(d.theme, look)} theme={d.theme} stage onClick={() => { props.onOpen(d); }} />
              <button type="button" style={{ marginTop: 6 }} onClick={() => { props.onDelete(d); }}>Delete</button>
            </div>
          ))}
          <h2 className="wide">Ready-made</h2>
          {PRESETS.map((d) => <Card key={d.name} name={d.name} about={label(d)} {...design(d)} scheme={schemeFor(d.theme, look)} theme={d.theme} stage onClick={() => { props.onOpen(d); }} />)}
          <button type="button" className="wide" onClick={() => { props.onOpen({ name: "My widget", size: props.size, theme: "auto", items: [] }); }}>Start empty</button>
        </div>
      )}
      <hr />
      <p className="soft" id="dataNote">{props.dataNote}</p>
      <button type="button" id="data" onClick={props.onData}>{props.dataLabel}</button>
    </section>
  );
}
