import { readFileSync } from "node:fs";
export const PRESETS = new Function(`${readFileSync(new URL("../designer/presets.js", import.meta.url), "utf8")}; return PRESETS;`)();
