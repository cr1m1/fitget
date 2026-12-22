// Run after changing src/:  npm run build
// 1. fitget.js: src/main.ts as one Scriptable script.
// 2. fitget.min.js: the same script on one line, for pasting into Scriptable, which can lose line breaks.
// 3. Copies of both, and of the Scriptable stand-in, for the Mac app.
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { minify } from "terser";

const at = (name) => new URL(name, import.meta.url);
const HEADER = `// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-purple; icon-glyph: heartbeat;

// fitget: widgets built from your Google Health data. https://github.com/cr1m1/fitget
// Built from src/ by npm run build. Change that file instead.`;
await build({
  entryPoints: [at("../src/main.ts").pathname],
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
  mangle: true, // local names only: top-level names and properties stay as written
  format: { comments: false, ascii_only: true },
});
if (code.includes("\n")) throw new Error("fitget.min.js still has a line break");
writeFileSync(at("../fitget.min.js"), code);
// 3. The Mac app's copies: the same files, inside its Swift package, so Xcode bundles them.
const resources = new URL("../mac/FitgetKit/Sources/FitgetKit/Resources/", import.meta.url);
for (const [name, from] of [["fitget.js", at("../fitget.js")], ["fitget.min.js", at("../fitget.min.js")], ["shim.js", at("shim.js")], ["sample.js", at("sample.js")]]) {
  writeFileSync(new URL(name, resources), readFileSync(from));
}
console.log(`fitget.min.js: ${code.length} characters on one line`);
