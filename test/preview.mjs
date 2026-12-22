// Draws every block and design with SwiftUI, which Scriptable also uses, and checks that every icon exists:
//   node test/preview.mjs <output folder>
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engine, sampleHistory } from "./run.mjs";
import { PRESETS } from "./presets.mjs";

const out = process.argv[2] ?? join(import.meta.dirname, "previews");
mkdirSync(out, { recursive: true });
const screen = [393, 852];
const { BLOCKS, HealthData, localDay, checkDesign, drawDesign, METRICS } = await engine({ screen });
const today = localDay(new Date());
const d = new HealthData(sampleHistory(today), today);
const SIZES = { small: [158, 158], medium: [338, 158], large: [338, 354] };
const jobs = [];
const add = (name, design, look, data = d) => jobs.push({ name, size: SIZES[design.size], look, widget: drawDesign(checkDesign(design), data) });

// Pack all the blocks of one size into as few widgets as possible.
for (const [w, h, size, spots] of [[1, 1, "medium", 8], [2, 1, "large", 8], [2, 2, "large", 4], [4, 1, "large", 4], [4, 2, "large", 2], [4, 4, "large", 1]]) {
  const ids = Object.keys(BLOCKS).filter((id) => BLOCKS[id].sizes.some(([a, b]) => a === w && b === h));
  for (let page = 0; page * spots < ids.length; page++) {
    const items = ids.slice(page * spots, (page + 1) * spots).map((block, i) => ({ block, x: (i % (4 / w)) * w, y: Math.floor(i / (4 / w)) * h, w, h }));
    for (const look of ["light", "dark"]) add(`blocks-${w}x${h}-${page}-${look}`, { name: "p", size, theme: "auto", items }, look);
  }
}
for (const [i, design] of PRESETS.entries()) add(`preset-${i}`, design, "light");
add("preset-0-clear", PRESETS[0], "clear");
add("empty", PRESETS[0], "light", new HealthData({}, today));
writeFileSync(join(out, "jobs.json"), JSON.stringify({ jobs, symbols: [...new Set(Object.values(METRICS).map((m) => m.icon))] }));
execFileSync("swift", [join(import.meta.dirname, "render.swift"), out], { stdio: "inherit" });
