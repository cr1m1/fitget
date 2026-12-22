// Loads fitget.js in Node the way Scriptable runs it, on the stand-in in shim.js. setup.mjs and the tests use it.
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
export const createScriptable = new Function(`${read("./shim.js")}; return createScriptable;`)();
export const sampleHistory = new Function(`${read("./sample.js")}; return sampleHistory;`)();
const AsyncFunction = (async () => {}).constructor;

/** Runs the script as Scriptable would and returns what it recorded. `min` runs the one-line build. */
export async function runScript(options, { min = false } = {}) {
  const { globals, out } = createScriptable(options);
  await new AsyncFunction(...Object.keys(globals), read(min ? "../fitget.min.js" : "../fitget.js"))(...Object.values(globals));
  return out;
}

/** The engine's api object (src/engine/api.ts), as the designers get it. */
export async function loadEngine(options, { min = false } = {}) {
  const { globals } = createScriptable(options);
  let api;
  await new AsyncFunction(...Object.keys(globals), "fitgetHost", read(min ? "../fitget.min.js" : "../fitget.js"))(...Object.values(globals), (exports) => { api = exports; });
  return api;
}
