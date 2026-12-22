import { type Night, sum } from "./datatypes";
import type { Day } from "./dates";
import { dayName, monthName, updatedAt } from "./format";
import { bar, drawing, faint, icon, ink, muted, row, small } from "./look";
import { average, type HealthData, metricById, spread } from "./metrics";
import type { HueName } from "./palette";

// ---------- Charts ----------

/** Splits a range into bars or points: days up to a month, then weeks, then months for a year of bars. */
export interface Bucket { day: Day; value: number | null; current: boolean; label: string }
export function buckets(d: HealthData, id: string, range: number, { months = false } = {}): Bucket[] {
  const days = d.days(range);
  if (range <= 31) return days.map((day) => ({ day, value: d.on(id, day), current: day === d.today, label: dayName(day, "narrow") }));
  const groups: Day[][] = [];
  if (months) {
    for (const day of days) {
      const open = groups[groups.length - 1];
      if (open?.[0]?.slice(0, 7) === day.slice(0, 7)) open.push(day);
      else groups.push([day]);
    }
    if (groups.length > 12) groups.shift();
  } else {
    for (let end = days.length; end > 0; end -= 7) groups.unshift(days.slice(Math.max(0, end - 7), end));
  }
  return groups.map((group, i) => {
    const finished = group.filter((day) => !(metricById(id).total && day === d.today));
    const values = finished.map((day) => d.on(id, day)).filter((v) => v !== null);
    const last = group[group.length - 1] ?? d.today;
    return { day: last, value: average(values), current: i === groups.length - 1, label: months ? monthName(last).charAt(0) : "" };
  });
}

export function barChart(parent: WidgetContainer, list: Bucket[], hueName: HueName, width: number, height: number, { labels = false, goal }: { labels?: boolean; goal?: number } = {}) {
  const plot = height - (labels ? 14 : 0);
  const values = list.map((p) => p.value ?? 0);
  const top = Math.max(...values, goal ?? 0, 1e-9);
  const slot = width / list.length;
  const thick = Math.min(24, slot * (list.length > 20 ? 0.72 : 0.68));
  drawing(parent, width, plot, hueName, (pen) => {
    list.forEach(({ value, current }, i) => {
      const tall = value === null ? 2 : Math.max(2, (value / top) * plot);
      pen.block(i * slot + (slot - thick) / 2, plot - tall, thick, tall, 4, value === null ? 0.15 : current ? 1 : 0.38);
    });
    if (goal) for (let x = 0; x < width; x += 7) pen.line([[x, plot - (goal / top) * plot + 0.5], [Math.min(width, x + 4), plot - (goal / top) * plot + 0.5]], 1, 0.7);
  });
  if (!labels) return;
  const line = parent.addStack();
  for (const { label, current } of list) {
    const box = line.addStack();
    box.size = new Size(slot, 14);
    box.centerAlignContent();
    box.addSpacer();
    small(box, label || " ", current ? ink() : muted(), 9);
    box.addSpacer();
  }
}

/** A line with a shaded band for the usual range. The scale fits the data, so the line shows shape, not size. */
export function lineChart(parent: WidgetContainer, list: Bucket[], hueName: HueName, width: number, height: number, { band }: { band?: [number, number] | null } = {}) {
  const known = list.map((p) => p.value).filter((v) => v !== null);
  if (known.length < 2) return void small(parent, "Not enough days yet");
  const edges = band ? [...known, ...band] : known;
  const low = Math.min(...edges);
  const span = Math.max(...edges) - low || 1;
  const x = (i: number) => 4 + (i / (list.length - 1)) * (width - 8);
  const y = (v: number) => 5 + (1 - (v - low) / span) * (height - 10);
  drawing(parent, width, height, hueName, (pen) => {
    if (band) pen.block(0, y(band[1]), width, Math.max(2, y(band[0]) - y(band[1])), 4, 0.16);
    const points = list.flatMap(({ value }, i): [number, number][] => (value === null ? [] : [[x(i), y(value)]]));
    pen.line(points, 2);
    const end = points[points.length - 1];
    if (end) pen.dot(end[0], end[1], 4);
  });
}

/** Average plus or minus one standard deviation over the last 60 days. */
export function usualBand(d: HealthData, id: string): [number, number] | null {
  const values = d.before(id, d.today, 60);
  return values.length < 10 ? null : [(average(values) ?? 0) - spread(values), (average(values) ?? 0) + spread(values)];
}

export const STAGES: [keyof Night, string, number][] = [["deep", "Deep", 1], ["rem", "REM", 0.6], ["light", "Light", 0.3]];

/** One whole split into parts, stepped in opacity so the parts survive tinted Home Screens. */
export interface Part { value: number; color: Color; name: string; label: string }
export function splitBar(parent: WidgetContainer, parts: Pick<Part, "value" | "color">[], width: number, height = 8) {
  const shown = parts.filter((p) => p.value > 0);
  if (!shown.length) { bar(parent, width, height, faint()); return; }
  const room = width - 2 * (shown.length - 1);
  const total = sum(shown.map((p) => p.value));
  const line = row(parent, 2);
  for (const { value, color } of shown) bar(line, Math.max(4, (value / total) * room), height, color);
}

export function legend(parent: WidgetContainer, parts: Pick<Part, "name" | "label" | "color">[]) {
  const line = row(parent);
  parts.forEach(({ name, label, color }, i) => {
    if (i) line.addSpacer();
    bar(line, 6, 6, color);
    line.addSpacer(3);
    small(line, name, muted(), 10);
    line.addSpacer(3);
    small(line, label, ink(), 10);
  });
}

/** The fetch time. Tapping it fetches again. */
export function refreshControl(parent: WidgetContainer, d: HealthData) {
  const control = row(parent, 3);
  small(control, updatedAt(d), muted(), 10);
  icon(control, "arrow.clockwise", 8, muted());
  control.setAction("Refresh", { id: "refresh" });
}
