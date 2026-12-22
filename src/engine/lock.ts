import { pad } from "./dates";
import { format, shortName } from "./format";
import { icon, row, text } from "./look";
import { type HealthData, metricById } from "./metrics";

// ---------- Lock Screen ----------

export const LOCK_METRICS: string[] = ["sleep", "hrv", "eaten"];
export const LOCK: Partial<Record<string, (widget: ListWidget, d: HealthData) => void>> = {
  accessoryRectangular(widget, d) {
    for (const id of LOCK_METRICS) {
      const line = row(widget, 5);
      icon(line, metricById(id).icon, 12, Color.white());
      text(line, d.now(id) === null ? `No ${shortName(id).replace("Sleep", "sleep").replace("Food", "food")} yet` : format(id, d.now(id)), Font.semiboldRoundedSystemFont(15), Color.white());
      line.addSpacer();
    }
  },
  accessoryCircular(widget, d) {
    widget.addAccessoryWidgetBackground = true;
    const sleep = d.now("sleep");
    const centered = (draw: (line: WidgetStack) => void) => {
      const line = widget.addStack();
      line.addSpacer();
      draw(line);
      line.addSpacer();
    };
    centered((line) => { icon(line, metricById("sleep").icon, 11, Color.white()); });
    centered((line) => text(line, sleep === null ? "–" : `${Math.floor(sleep / 60)}:${pad(sleep % 60)}`, Font.semiboldRoundedSystemFont(17), Color.white()));
  },
  accessoryInline(widget, d) {
    widget.addImage(SFSymbol.named(metricById("sleep").icon).image);
    widget.addText(`${format("sleep", d.now("sleep"))} · ${format("hrv", d.now("hrv"))}`);
  },
};
