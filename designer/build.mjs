// Run after changing fitget.js:  npm run build
// 1. fitget.min.js: the same script on one line, for pasting into Scriptable, which can lose line breaks.
// 2. designer/engine.js: that one line wrapped in a function, so the designer runs exactly what the phone runs.
import { readFileSync, writeFileSync } from "node:fs";
import { minify } from "terser";
import { createScriptable } from "../test/run.mjs";

const at = (name) => new URL(name, import.meta.url);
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
