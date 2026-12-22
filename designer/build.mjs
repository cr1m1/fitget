// Run after changing src/:  npm run build
// 1. fitget.js: src/fitget.ts as one Scriptable script.
// 2. fitget.min.js: the same script on one line, for pasting into Scriptable, which can lose line breaks.
// 3. designer/engine.js: that one line wrapped in a function, so the designer runs exactly what the phone runs.
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { minify } from "terser";
import { createScriptable } from "../test/run.mjs";

const at = (name) => new URL(name, import.meta.url);
const HEADER = `// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-purple; icon-glyph: heartbeat;

// fitget: widgets built from your Google Health data. https://github.com/cr1m1/fitget
// Built from src/fitget.ts by npm run build. Change that file instead.`;
await build({
  entryPoints: [at("../src/fitget.ts").pathname],
  outfile: at("../fitget.js").pathname,
  bundle: true,
  format: "esm", // keeps the top-level await Scriptable runs
  target: "es2022",
  platform: "neutral",
  banner: { js: HEADER },
  logLevel: "warning",
});
const { code } = await minify(readFileSync(at("../fitget.js"), "utf8"), {
  module: true, // allows the top-level await Scriptable runs
  compress: false,
  mangle: false,
  format: { comments: false, ascii_only: true },
});
if (code.includes("\n")) throw new Error("fitget.min.js still has a line break");
writeFileSync(at("../fitget.min.js"), code);
writeFileSync(at("engine.js"), `// Made by build.mjs from fitget.js. Change that file instead.
async function fitgetEngine({ ${Object.keys(createScriptable().globals).join(", ")} }, fitgetHost) {
//<fitget.js>
${code}
//</fitget.js>
}
`);
console.log(`fitget.min.js: ${code.length} characters on one line`);
