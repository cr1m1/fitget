// What the engine offers to hosts that draw and edit designs: the web designer and the Mac app.
// fitget.js hands this object to `fitgetHost` when a host defines one. Add to it rather than reaching inside.
import { BLOCKS, hueOf, optionsOf, rangeName, typesFor } from "./blocks";
import { TYPES } from "./datatypes";
import { addDays, localDay, today } from "./dates";
import { DEFAULTS, GAP, MAC_FRAMES, PADDING, SIZES, areaSize, checkDesign, drawBlock, drawDesign, packDesign, split, unpackDesign, widgetSize } from "./designs";
import * as editor from "./editor";
import { format, shortName } from "./format";
import { checkClient, SCOPES, signIn, signedIn } from "./google";
import { loadHistory } from "./history";
import { setHost } from "./host";
import { HealthData, METRICS } from "./metrics";
import { HUES, THEMES } from "./palette";
import { PRESETS } from "./presets";

export const api = {
  METRICS, BLOCKS, SIZES, THEMES, HUES, TYPES, DEFAULTS, PRESETS, HealthData, GAP, PADDING, MAC_FRAMES,
  addDays, localDay, today, split, checkDesign, drawDesign, drawBlock, areaSize, widgetSize, packDesign, unpackDesign,
  optionsOf, hueOf, typesFor, format, rangeName, shortName,
  setHost, loadHistory, signIn, signedIn, checkClient, SCOPES, editor,
};
export type Api = typeof api;
