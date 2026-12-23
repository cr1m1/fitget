// Designs to start from and blocks to add. Pictures draw with the data the designer is showing.
import { memo, type ReactNode, useDeferredValue, useMemo, useState } from "react";
import { areaSize, blockById, type Design, drawBlock, drawDesign, type HealthData, type Item, PRESETS, SIZES, type SizeName, type WidgetNode, widgetSize } from "../engine";
import { copy, findBlocks, sizeFor, TOPICS } from "../../../src/engine/editor";
import type { Look } from "../render";
import { Icon } from "./Icon";
import { Segmented } from "./Segmented";
import { WidgetView } from "./WidgetView";

export type Tab = "Designs" | "Blocks";
interface Props {
  tab: Tab; look: Look; data: HealthData; saved: Design[]; design: Design; picking: boolean;
  onTab: (tab: Tab) => void; onAdd: (block: string, options?: Item["options"]) => void; onOpen: (design: Design) => void; onDelete: (design: Design) => void;
  onEmpty: (size: SizeName) => void; footer: ReactNode;
}

const NAMES: Record<SizeName, string> = { small: "Small", medium: "Medium", large: "Large" };
const ALL = Object.keys(SIZES) as SizeName[];
const same = (a: Design, b: Design) => JSON.stringify(a) === JSON.stringify(b);

/** One block on its own, at its natural size. */
function blockTree(item: Item, data: HealthData): { tree: WidgetNode; width: number; height: number } {
  const size = areaSize("large", item);
  const widget = drawDesign({ name: "", size: "large", theme: "auto", items: [] }, data) as unknown as { addStack(): { size: unknown } };
  const box = widget.addStack();
  box.size = size;
  drawBlock(box as never, item, data);
  return { tree: box as unknown as WidgetNode, width: size.width, height: size.height };
}

const DesignCard = memo(function DesignCard({ design, data, look, open, onOpen, onDelete }: { design: Design; data: HealthData; look: Look; open: boolean; onOpen: (d: Design) => void; onDelete?: ((d: Design) => void) | undefined }) {
  const [width, height] = widgetSize(design.size);
  const tree = useMemo(() => drawDesign(copy(design), data) as unknown as WidgetNode, [design, data]);
  const scale = (design.size === "medium" ? 306 : 146) / width;
  return (
    <div className="design" style={{ width: width * scale }}>
      <button type="button" className="card" data-name={design.name} aria-label={`${design.name}, ${NAMES[design.size]}`} aria-current={open} onClick={() => { onOpen(design); }}>
        <span className={look === "tinted" ? "picture tinted" : "picture"} style={{ borderRadius: 26 * scale }}><WidgetView tree={tree} width={width} height={height} scale={scale} look={look} theme={design.theme} /></span>
        {design.name}
      </button>
      {onDelete && <button type="button" className="plain delete" aria-label={`Delete ${design.name}`} title="Delete" onClick={() => { onDelete(design); }}><Icon name="trash" /></button>}
    </div>
  );
});

function Designs({ saved, design, data, look, onOpen, onDelete, onEmpty }: Props) {
  const [size, setSize] = useState<SizeName | "all">("all");
  const section = (title: string, designs: Design[], remove?: (d: Design) => void) => {
    const shown = designs.filter((d) => size === "all" || d.size === size);
    return shown.length > 0 && (
      <section key={title}><h2>{title}</h2>
        <div className="designs">{shown.map((d) => <DesignCard key={`${d.size}-${d.name}`} design={d} data={data} look={look} open={same(d, design)} onOpen={onOpen} onDelete={remove} />)}</div>
      </section>
    );
  };
  return (
    <>
      <Segmented id="filter" className="chips" label="Widget size" value={size} onChange={setSize} options={[{ id: "all", name: "All sizes" }, ...ALL.map((id) => ({ id, name: NAMES[id] }))]} />
      {section("My designs", [...saved].reverse(), onDelete)}
      {ALL.map((s) => section(NAMES[s], PRESETS.filter((d) => d.size === s)))}
      <section><h2>Start from scratch</h2>
        <div className="row">{ALL.map((s) => <button key={s} type="button" id={`empty-${s}`} onClick={() => { onEmpty(s); }}>{NAMES[s]}</button>)}</div>
      </section>
    </>
  );
}

function Blocks({ design, data, look, picking, onAdd }: Props) {
  const [topic, setTopic] = useState("All");
  const [query, setQuery] = useState("");
  const words = useDeferredValue(query);
  const found = useMemo(() => findBlocks(topic, words).map((f) => ({ ...f, ...blockTree({ block: f.block, x: 0, y: 0, w: f.w, h: f.h, ...(f.options && { options: f.options }) }, data) })), [topic, words, data]);
  const full = !sizeFor(design, "number");
  const groups = [...new Set(found.map((f) => f.group))];
  return (
    <>
      <input id="search" type="search" placeholder="Search, such as water or sleep" aria-label="Search blocks" value={query} onChange={(e) => { setQuery(e.target.value); }} />
      <Segmented id="topic" className="chips" label="Topic" value={topic} onChange={setTopic} options={TOPICS.map((t) => ({ id: t, name: t }))} />
      {full && <p className="callout">This widget is full. Remove a block to make room for another.</p>}
      {picking && <p className="picking">Pick a block for the cell you chose</p>}
      {groups.map((group) => (
        <section key={group}><h2>{group === "Charts" && topic !== "All" && topic !== "Charts" ? `Charts that show ${topic.toLowerCase()}` : group}</h2>
          <div className="blocks">
            {found.filter((f) => f.group === group).map((f) => {
              const needs = sizeFor(design, f.block);
              const block = blockById(f.block);
              return (
                <button key={f.block} type="button" className="card" data-name={block.name} onClick={() => { onAdd(f.block, f.options); }}>
                  <span className={`thumb ${look}`}><WidgetView tree={f.tree} width={f.width} height={f.height} scale={Math.min(1, 130 / f.width, 88 / f.height)} look={look} theme="auto" corner={14} /></span>
                  {block.name}
                  {!full && needs !== design.size && <em>{needs ? `Makes it ${NAMES[needs]}` : "No room"}</em>}
                  <small>{block.about}</small>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {!found.length && <p className="soft">Nothing matches. Try sleep, HRV, water or trend.</p>}
    </>
  );
}

export function Library(props: Props) {
  return (
    <section id="library" aria-label="Library">
      <Segmented id="tab" label="Library" value={props.tab} options={[{ id: "Designs", name: "Designs" }, { id: "Blocks", name: "Blocks" }]} onChange={props.onTab} />
      <div id="cards">{props.tab === "Designs" ? <Designs {...props} /> : <Blocks {...props} />}</div>
      <footer>{props.footer}</footer>
    </section>
  );
}
