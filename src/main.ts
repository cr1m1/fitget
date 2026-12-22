// fitget: widgets built from your Google Health data. npm run build bundles this file into fitget.js for Scriptable.
// On your Mac, run npm start in the repository: it installs the script, signs in and sends designs through iCloud.
//
// How it fits together (src/engine):
//   datatypes  what to ask Google for, and how to read each day out of the answer
//   metrics    one number per day, taken from a type or worked out from several
//   blocks     small pieces that draw metrics at one or more grid sizes
//   designs    { name, size, theme, items: [{ block, x, y, w, h, options }] } on a grid of cells
//   host       the network, storage, secrets and clock, which src/scriptable/host.ts provides
//
// The web designer and the Mac widget run the same fitget.js and pass `fitgetHost` to get the engine.
import { BLOCKS, hueOf, optionsOf, rangeName, typesFor } from "./engine/blocks";
import { TYPES } from "./engine/datatypes";
import { addDays, localDay } from "./engine/dates";
import { areaSize, checkDesign, DEFAULTS, drawBlock, drawDesign, GAP, packDesign, PADDING, SIZES, split, unpackDesign, widgetSize } from "./engine/designs";
import { format, shortName } from "./engine/format";
import { SignedOut } from "./engine/google";
import { setHost } from "./engine/host";
import { HealthData, METRICS } from "./engine/metrics";
import { HUES, THEMES } from "./engine/palette";
import { PRESETS } from "./engine/presets";
import { ask, runInApp, runInWidget } from "./scriptable/app";
import { scriptableHost } from "./scriptable/host";

setHost(scriptableHost());

if (typeof fitgetHost === "function") {
  fitgetHost({ METRICS, BLOCKS, SIZES, THEMES, HUES, TYPES, DEFAULTS, HealthData, addDays, localDay, GAP, PADDING, split, checkDesign, drawDesign, drawBlock, areaSize, widgetSize, packDesign, unpackDesign, optionsOf, hueOf, typesFor, format, rangeName, shortName, PRESETS });
} else {
  try {
    await (config.runsInWidget ? runInWidget() : runInApp());
  } catch (error) {
    if (config.runsInWidget) throw error;
    await ask("Something went wrong", error instanceof SignedOut ? `${error.message} On your Mac, run npm start in the fitget folder and choose Sign in with Google.` : error instanceof Error ? error.message : String(error));
  }
  Script.complete();
}
