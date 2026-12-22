// The engine, running in the browser. The designer draws with the same src/engine code the phone runs:
// designer/shim.js stands in for Scriptable's drawing API, and the web host answers the host contract.
import shimSource from "../../designer/shim.js?raw";
import sampleSource from "../../designer/sample.js?raw";
import type { Histories } from "../../src/engine/history";
import { type Host, setHost } from "../../src/engine/host";

/** A node of the widget tree the shim builds, as render.ts draws it. */
export interface WidgetNode { type: string; children?: WidgetNode[]; [key: string]: unknown }
interface Shim { globals: Record<string, unknown> }
type CreateScriptable = (options?: Record<string, unknown>) => Shim;

// Both files are classic scripts that tests and the Mac widget also load, so they run as written.
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const createScriptable = (new Function(`${shimSource}; return createScriptable;`) as () => CreateScriptable)();
// eslint-disable-next-line @typescript-eslint/no-implied-eval
export const sampleHistory = (new Function(`${sampleSource}; return sampleHistory;`) as () => (today: string) => Histories)();

const { globals } = createScriptable();
Object.assign(globalThis, globals);
const SizeOf = globals.Size as new (width: number, height: number) => unknown;

/** The screen whose widget sizes the engine uses, in points. The device picker changes it. */
let screen: [number, number] = [402, 874];
export function setScreen(next: [number, number]) {
  screen = next;
}
(globalThis as Record<string, unknown>).Device = { screenSize: () => new SizeOf(...screen) };

/** The designer never talks to Google and keeps nothing but drafts, so its host is small. */
const webHost: Host = {
  fetch: () => Promise.reject(new Error("The designer doesn't fetch health data.")),
  storage: {
    read: (name) => { try { return localStorage.getItem(`fitget.${name}`); } catch { return null; } },
    write: (name, text) => { try { localStorage.setItem(`fitget.${name}`, text); } catch { /* storage can be off */ } },
  },
  inbox: { read: () => Promise.resolve(null), remove: () => undefined },
  secrets: { get: () => null, set: () => undefined },
  now: () => Date.now(),
};
setHost(webHost);

export { BLOCKS, type Block, blockById, hueOf, type Option, optionsOf, rangeName } from "../../src/engine/blocks";
export { addDays, localDay, today } from "../../src/engine/dates";
export { areaSize, checkDesign, type Design, drawBlock, drawDesign, GAP, type Item, packDesign, PADDING, type SizeName, SIZES, widgetSize } from "../../src/engine/designs";
export { HealthData, METRICS, metricById } from "../../src/engine/metrics";
export { HUES, type HueName, THEMES } from "../../src/engine/palette";
export { PRESETS } from "../../src/engine/presets";
