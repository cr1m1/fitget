import { barChart, type Bucket, buckets, legend, lineChart, refreshControl, splitBar, STAGES, usualBand } from "./charts";
import { sum, type TypeId } from "./datatypes";
import { addDays, civil, type Day, pad } from "./dates";
import type { Design, Item } from "./designs";
import { clockTime, dayName, difference, duration, format, plain, shortName } from "./format";
import { bar, column, drawing, figure, figureSize, heading, hue, icon, ink, muted, paragraph, ring, row, small, text } from "./look";
import { average, clamp, type HealthData, metricById, METRICS, SLEEP_GOAL, spread, unusual } from "./metrics";
import type { HueName } from "./palette";

// ---------- Blocks ----------
// draw(b) gets { box, w, h, cols, rows, d, o, color(alpha), hue }. w and h are the points inside the block's padding.
// sizes are [columns, rows] in grid cells. options name the choices the designer offers.

/** The settings a block reads. Each block only reads the ones its `options` declare, which always have a value. */
export interface Options { metric: string; second: string; third: string; other: string; range: number; goal?: number; set: string; when: string; color?: HueName }
export type Option =
  | { kind: "metric"; value: string; list: string[] }
  | { kind: "range"; value: number; list: number[] }
  | { kind: "choice"; value: string; list: string[] }
  | { kind: "goal"; value?: undefined; list?: undefined }
  | { kind: "number"; value: number | undefined; unit: string; list?: undefined };
/** What a block draws into: w and h are the points inside its padding, cols and rows its grid cells. */
export interface Box { box: WidgetStack; w: number; h: number; cols: number; rows: number; d: HealthData; o: Options; hue: HueName; color: (alpha?: number) => Color }
export interface Block {
  name: string; group: string; about: string;
  sizes: [number, number][];
  options?: Record<string, Option>;
  plain?: boolean;
  needs?: (o: Options) => string[];
  draw: (b: Box) => void;
}

export const ALL = Object.keys(METRICS);
export const WITH_GOAL = ALL.filter((id) => metricById(id).goal);
export const COUNTABLE = ALL.filter((id) => metricById(id).unit !== "clock" && !metricById(id).signed);
export const RANGES = [7, 14, 30, 90, 365];
export const rangeName = (range: number) => ({ 7: "7 days", 14: "14 days", 30: "30 days", 90: "3 months", 365: "1 year" } as Record<number, string>)[range] ?? `${range} days`;

export const metricOption = (value: string, list = ALL): Option => ({ kind: "metric", value, list });
export const rangeOption = (value: number, list = RANGES): Option => ({ kind: "range", value, list });
export const goalOption: Option = { kind: "goal" };

export const goalOf = (o: Options) => o.goal ?? metricById(o.metric).goal ?? 1;
export const met = (id: string, value: number | null, goal: number) => value !== null && (metricById(id).better < 0 ? value <= goal : value >= goal);

/** Today's number, or yesterday's in grey while today's is still on its way, or a note when there is neither. */
export function reading(b: Pick<Box, "box" | "d">, id: string, size: number) {
  const value = b.d.now(id);
  if (value === null) return void small(b.box, "No data yet");
  figure(b.box, format(id, value), size, b.d.waiting(id) ? muted() : ink());
}
/** A heading's note, which gives way to "Yesterday" while today's number is on its way. */
const noteFor = (b: Pick<Box, "d">, id: string, note: string | null) => (b.d.waiting(id) ? "Yesterday" : note);

export const BLOCKS: Record<string, Block> = {
  // ----- Any metric -----
  number: {
    name: "Number", group: "Charts", about: "Today's value, with your usual next to it", sizes: [[1, 1], [2, 1]],
    options: { metric: metricOption("hrv") },
    draw(b) {
      const { metric } = b.o;
      const value = b.d.now(metric);
      if (b.cols === 1) {
        icon(b.box, metricById(metric).icon, 12, b.color());
        b.box.addSpacer();
        figure(b.box, format(metric, value), figureSize(format(metric, value), b.w, 16), b.d.waiting(metric) ? muted() : ink());
        return void small(b.box, shortName(metric), muted(), 9);
      }
      const usual = b.d.usual(metric);
      heading(b, shortName(metric), metricById(metric).icon, noteFor(b, metric, usual === null ? null : `Usual ${format(metric, usual)}`));
      b.box.addSpacer();
      reading(b, metric, 20);
    },
  },
  trend: {
    name: "Trend line", group: "Charts", about: "The shape over time, with your usual range shaded", sizes: [[2, 1], [2, 2], [4, 1], [4, 2]],
    options: { metric: metricOption("hrv"), range: rangeOption(30) },
    draw(b) {
      const { metric, range } = b.o;
      const list = buckets(b.d, metric, range);
      const band = range <= 31 ? usualBand(b.d, metric) : null;
      if (b.rows === 1) {
        const line = row(b.box);
        const side = column(line);
        side.size = new Size(b.w * (b.cols === 4 ? 0.3 : 0.56), b.h);
        heading({ ...b, box: side }, shortName(metric), metricById(metric).icon);
        side.addSpacer();
        reading({ ...b, box: side }, metric, 18);
        line.addSpacer();
        lineChart(line, list, b.hue, b.w * (b.cols === 4 ? 0.66 : 0.4), b.h - 4, { band }); return;
      }
      heading(b, shortName(metric), metricById(metric).icon, noteFor(b, metric, rangeName(range)));
      b.box.addSpacer(2);
      reading(b, metric, 22);
      b.box.addSpacer();
      lineChart(b.box, list, b.hue, b.w, b.h - 54, { band });
    },
  },
  bars: {
    name: "Bars", group: "Charts", about: "Days, weeks or months side by side", sizes: [[2, 1], [2, 2], [4, 1], [4, 2]],
    options: { metric: metricOption("steps", COUNTABLE), range: rangeOption(7) },
    draw(b) {
      const { metric, range } = b.o;
      const list = buckets(b.d, metric, range, { months: range === 365 });
      const mean = b.d.mean(metric, range);
      if (b.rows === 1) {
        const line = row(b.box);
        const side = column(line);
        side.size = new Size(b.w * (b.cols === 4 ? 0.3 : 0.56), b.h);
        heading({ ...b, box: side }, shortName(metric), metricById(metric).icon);
        side.addSpacer();
        reading({ ...b, box: side }, metric, 18);
        line.addSpacer();
        barChart(line, list, b.hue, b.w * (b.cols === 4 ? 0.66 : 0.4), b.h - 4); return;
      }
      heading(b, shortName(metric), metricById(metric).icon, noteFor(b, metric, mean === null ? null : `Avg ${format(metric, mean)}`));
      b.box.addSpacer(2);
      reading(b, metric, 22);
      b.box.addSpacer();
      barChart(b.box, list, b.hue, b.w, b.h - 54, { labels: range === 7 || range === 365 || (range === 14 && b.cols === 4) });
    },
  },
  goal: {
    name: "Goal ring", group: "Charts", about: "How close today is to your goal", sizes: [[1, 1], [2, 1], [2, 2]],
    options: { metric: metricOption("steps", WITH_GOAL), goal: goalOption },
    draw(b) {
      const { metric } = b.o;
      const goal = goalOf(b.o);
      const value = b.d.now(metric);
      const share = value === null ? 0 : value / goal;
      if (b.cols === 1 || b.rows === 2) {
        const side = b.cols === 1 ? Math.min(b.w, b.h) : Math.min(b.w, b.h - 34);
        if (b.rows === 2) { heading(b, shortName(metric), metricById(metric).icon); b.box.addSpacer(); }
        const line = row(b.box);
        line.size = new Size(b.w, side);
        line.addSpacer();
        const inside = ring(line, share, side - 4, b.cols === 1 ? 5 : 9, b.color());
        if (b.cols === 1) icon(inside, metricById(metric).icon, 14, b.color());
        else figure(inside, `${Math.round(share * 100)}%`, 20);
        line.addSpacer();
        if (b.rows === 1) return;
        b.box.addSpacer();
        const foot = row(b.box);
        foot.addSpacer();
        small(foot, `${format(metric, value)} of ${format(metric, goal)}`, muted(), 10);
        return void foot.addSpacer();
      }
      const line = row(b.box, 10);
      const inside = ring(line, share, b.h - 4, 6, b.color());
      icon(inside, metricById(metric).icon, 12, b.color());
      const side = column(line);
      small(side, shortName(metric));
      figure(side, format(metric, value), 18);
      small(side, `of ${format(metric, goal)}`, muted(), 10);
    },
  },
  calendar: {
    name: "Calendar", group: "Charts", about: "Months at a glance. Stronger color is a higher value", sizes: [[2, 2], [4, 1], [4, 2]],
    options: { metric: metricOption("steps") },
    draw(b) {
      const { metric } = b.o;
      const plot = b.h - 20;
      const cell = plot / 7;
      const weeks = Math.floor((b.w + 2) / cell);
      const weekday = (new Date(`${b.d.today}T12:00`).getDay() + 6) % 7;
      const days = b.d.days((weeks - 1) * 7 + weekday + 1);
      const values = days.map((day) => b.d.on(metric, day));
      const known = values.filter((v) => v !== null).sort((x, y) => x - y);
      heading(b, shortName(metric), metricById(metric).icon, `${weeks} weeks`);
      b.box.addSpacer();
      drawing(b.box, b.w, plot, b.hue, (pen) => {
        const inset = (b.w - weeks * cell) / 2;
        values.forEach((value, i) => {
          // Steps by rank, so one extreme day doesn't wash out the rest.
          const step = value === null ? 0.08 : [0.25, 0.45, 0.7, 1][Math.min(3, Math.floor((4 * known.indexOf(value)) / known.length))];
          pen.block(inset + Math.floor(i / 7) * cell, (i % 7) * cell, cell - 2, cell - 2, 3, step);
        });
      });
    },
  },
  compare: {
    name: "Then and now", group: "Charts", about: "This period against the one before it", sizes: [[2, 1], [2, 2]],
    options: { metric: metricOption("steps", COUNTABLE), range: rangeOption(7, [7, 30, 90]) },
    draw(b) {
      const { metric, range } = b.o;
      const now = b.d.mean(metric, range);
      const before = b.d.mean(metric, range, range);
      if (now === null || before === null) { heading(b, shortName(metric), metricById(metric).icon); b.box.addSpacer(); return void small(b.box, "Not enough days yet"); }
      heading(b, shortName(metric), metricById(metric).icon, b.rows === 2 ? "Daily average" : rangeName(range));
      b.box.addSpacer();
      if (b.rows === 1) {
        const line = b.box.addStack();
        line.bottomAlignContent();
        figure(line, format(metric, now), 20);
        line.addSpacer();
        return void small(line, difference(metric, now - before), ink(), 12);
      }
      figure(b.box, difference(metric, now - before), 24);
      b.box.addSpacer();
      const top = Math.max(now, before, 1e-9);
      for (const [label, value, alpha] of [[`Last ${rangeName(range)}`, now, 1], ["Before that", before, 0.38]] as [string, number, number][]) {
        const line = row(b.box);
        small(line, label, muted(), 10);
        line.addSpacer();
        small(line, format(metric, value), ink(), 10);
        b.box.addSpacer(2);
        bar(b.box, Math.max(4, (value / top) * b.w), 7, b.color(alpha));
        b.box.addSpacer(5);
      }
    },
  },
  records: {
    name: "Range", group: "Charts", about: "Your lowest, average and highest day", sizes: [[2, 1], [2, 2], [4, 1]],
    options: { metric: metricOption("restingHr"), range: rangeOption(90) },
    draw(b) {
      const { metric, range } = b.o;
      const values = b.d.before(metric, b.d.today, range);
      heading(b, shortName(metric), metricById(metric).icon, rangeName(range));
      b.box.addSpacer();
      if (!values.length) return void small(b.box, "No data yet");
      const parts: [string, number][] = [["Low", Math.min(...values)], ["Average", average(values) ?? 0], ["High", Math.max(...values)]];
      if (b.rows === 1) {
        const line = row(b.box);
        parts.forEach(([label, value], i) => {
          if (i) line.addSpacer();
          const part = column(line);
          text(part, b.cols === 4 ? format(metric, value) : format(metric, value).split(" ")[0] ?? "", Font.semiboldRoundedSystemFont(b.cols === 4 ? 16 : 13));
          small(part, label, muted(), 9);
        });
        return;
      }
      parts.reverse().forEach(([label, value], i) => {
        if (i) b.box.addSpacer();
        const line = row(b.box);
        small(line, label);
        line.addSpacer();
        figure(line, format(metric, value), 18);
      });
    },
  },
  streak: {
    name: "Streak", group: "Charts", about: "Days in a row at your goal", sizes: [[1, 1], [2, 1], [4, 1]],
    options: { metric: metricOption("steps", WITH_GOAL), goal: goalOption },
    draw(b) {
      const { metric } = b.o;
      const goal = goalOf(b.o);
      const hit = (day: Day) => met(metric, b.d.on(metric, day), goal);
      // A day that is still running can add to the streak but not break it.
      let count = hit(b.d.today) ? 1 : 0;
      for (let i = 1; hit(addDays(b.d.today, -i)); i++) count++;
      if (b.cols === 1) {
        icon(b.box, metricById(metric).icon, 12, b.color());
        b.box.addSpacer();
        figure(b.box, `${count} d`, 18);
        return void small(b.box, "Streak", muted(), 9);
      }
      heading(b, `${shortName(metric)} streak`, "flame.fill", `Goal ${format(metric, goal)}`);
      b.box.addSpacer();
      const line = row(b.box);
      figure(line, `${count} ${count === 1 ? "day" : "days"}`, 20);
      line.addSpacer();
      const days = b.d.days(b.cols === 4 ? 21 : 7);
      drawing(line, days.length * 8, 8, b.hue, (pen) => { days.forEach((day, i) => { pen.dot(i * 8 + 4, 4, 3, hit(day) ? 1 : 0.2); }); });
    },
  },
  weekdays: {
    name: "Weekday pattern", group: "Charts", about: "Your average Monday to Sunday", sizes: [[2, 2], [4, 1], [4, 2]],
    options: { metric: metricOption("steps", COUNTABLE), range: rangeOption(90, [30, 90, 365]) },
    draw(b) {
      const { metric, range } = b.o;
      const groups = Array.from({ length: 7 }, (): number[] => []);
      for (let i = 1; i <= range; i++) {
        const day = addDays(b.d.today, -i);
        const value = b.d.on(metric, day);
        if (value !== null) groups[(new Date(`${day}T12:00`).getDay() + 6) % 7]?.push(value);
      }
      const means = groups.map(average);
      const best = means.indexOf(Math.max(...means.filter((v) => v !== null)));
      // 1 January 2024 was a Monday.
      const list = means.map((value, i): Bucket => ({ day: `2024-01-0${i + 1}`, value, current: i === best, label: dayName(`2024-01-0${i + 1}`, "narrow") }));
      heading(b, shortName(metric), metricById(metric).icon, rangeName(range));
      if (best < 0) { b.box.addSpacer(); return void small(b.box, "No data yet"); }
      if (b.rows === 2) {
        b.box.addSpacer(3);
        paragraph(b.box, `${dayName(`2024-01-0${best + 1}`, "long")} is highest`, 13, ink(), 1);
        small(b.box, `${format(metric, means[best] ?? null)} on average`, muted(), 10);
      }
      b.box.addSpacer();
      barChart(b.box, list, b.hue, b.w, b.h - (b.rows === 2 ? 56 : 20), { labels: true });
    },
  },
  table: {
    name: "Long view", group: "Overview", about: "Several metrics across today, a week, a month and longer", sizes: [[4, 2], [4, 4]],
    options: { set: { kind: "choice", value: "Overview", list: ["Overview", "Sleep", "Body", "Activity", "Food"] } },
    needs: ({ set }) => TABLES[set] ?? [],
    draw(b) {
      const ids = (TABLES[b.o.set] ?? []).slice(0, b.rows === 4 ? 9 : 5);
      const name = b.w * 0.3;
      const cell = (b.w - name) / 4;
      const line = (label: (head: WidgetStack) => void, cells: string[], first?: boolean) => {
        const r = row(b.box);
        const head = row(r, 4);
        head.size = new Size(name, 0);
        label(head);
        head.addSpacer();
        cells.forEach((value, i) => {
          const box = row(r);
          box.size = new Size(cell, 0);
          box.addSpacer();
          text(box, value, first ? Font.mediumSystemFont(10) : i ? Font.regularRoundedSystemFont(12) : Font.semiboldRoundedSystemFont(12), first || i ? muted() : ink());
        });
      };
      line((head) => void small(head, b.o.set, ink(), 11), ["Today", "7 d", "30 d", "1 y"], true);
      for (const id of ids) {
        b.box.addSpacer();
        line((head) => { icon(head, metricById(id).icon, 9, hue(metricById(id).hue)); small(head, shortName(id), ink(), 11); },
          [b.d.now(id), ...[7, 30, 365].map((n) => b.d.mean(id, n))].map((v) => (metricById(id).unit === "kcal" || metricById(id).unit === "ml" ? (v === null ? "–" : format(id, v).split(" ")[0] ?? "") : format(id, v))));
      }
    },
  },
  changes: {
    name: "What changed", group: "Overview", about: "The biggest shifts this week against your last month", sizes: [[2, 2], [4, 2]],
    needs: () => CHANGE_METRICS,
    draw(b) {
      const found = CHANGE_METRICS.flatMap((id) => {
        const month = b.d.before(id, addDays(b.d.today, -7), 28);
        const week = b.d.mean(id, 7);
        if (month.length < 10 || week === null) return [];
        return [{ id, change: week - (average(month) ?? 0), size: Math.abs(week - (average(month) ?? 0)) / Math.max(spread(month), 1e-6) }];
      }).sort((x, y) => y.size - x.size);
      heading({ ...b, color: muted }, "What changed", "arrow.up.arrow.down", b.cols === 4 ? "This week against the 4 before" : null);
      if (!found.length) { b.box.addSpacer(); return void small(b.box, "Needs two weeks of data"); }
      for (const { id, change } of found.slice(0, b.cols === 4 ? 4 : 3)) {
        b.box.addSpacer();
        const line = row(b.box, 5);
        icon(line, metricById(id).icon, 11, hue(metricById(id).hue));
        small(line, shortName(id), ink(), 12);
        line.addSpacer();
        text(line, difference(id, change), Font.semiboldRoundedSystemFont(14));
      }
    },
  },
  link: {
    name: "Connection", group: "Overview", about: "Does one thing go with another? Compares your high and low days", sizes: [[2, 2], [4, 1], [4, 2]],
    options: {
      metric: metricOption("steps"), other: metricOption("sleep"),
      when: { kind: "choice", value: "Next day", list: ["Same day", "Next day"] }, range: rangeOption(90, [30, 90, 365]),
    },
    draw(b) {
      const { metric, other, when, range } = b.o;
      const pairs: [number, number][] = [];
      for (let i = range; i > 0; i--) {
        const day = addDays(b.d.today, -i);
        const [x, y] = [b.d.on(metric, day), b.d.on(other, when === "Next day" ? addDays(day, 1) : day)];
        if (x !== null && y !== null) pairs.push([x, y]);
      }
      heading(b, `${shortName(metric)} → ${shortName(other)}`, "link", b.cols === 4 ? rangeName(range) : null);
      b.box.addSpacer();
      if (pairs.length < 14) return void small(b.box, "Needs 14 matching days");
      const middle = pairs.map(([x]) => x).sort((x, y) => x - y)[Math.floor(pairs.length / 2)] ?? 0;
      const high = average(pairs.filter(([x]) => x >= middle).map(([, y]) => y));
      const low = average(pairs.filter(([x]) => x < middle).map(([, y]) => y));
      if (low === null || high === null) return void small(b.box, "Every day is the same");
      const after = when === "Next day" ? "after" : "on";
      const sentence = `${difference(other, high - low)} ${shortName(other).toLowerCase().replace("hrv", "HRV")} ${after} days with ${format(metric, middle)} or more ${shortName(metric).toLowerCase()}`;
      if (b.rows === 1) return void paragraph(b.box, sentence, 13, ink(), 2);
      figure(b.box, difference(other, high - low), 24);
      b.box.addSpacer(2);
      paragraph(b.box, `${shortName(other)} ${after} days with ${format(metric, middle)} or more ${shortName(metric).toLowerCase()}`, 11, muted(), 3);
      b.box.addSpacer();
      if (b.cols === 4) small(b.box, `${format(other, high)} against ${format(other, low)}. A pattern in ${pairs.length} days, not proof of a cause.`, muted(), 9);
      else small(b.box, `${pairs.length} days compared`, muted(), 9);
    },
  },

  // ----- Sleep -----
  today: {
    name: "Today", group: "Overview", about: "Sleep, HRV and food in one small block", sizes: [[2, 2]], plain: true,
    needs: () => ["sleep", "hrv", "eaten"],
    draw(b) {
      const top = heading(b, b.d.waiting("sleep") ? "Yesterday" : "Sleep", metricById("sleep").icon);
      refreshControl(top, b.d);
      b.box.addSpacer(3);
      const sleep = b.d.now("sleep");
      if (sleep === null) small(b.box, "No sleep yet", muted(), 16);
      else figure(b.box, duration(sleep), 32);
      b.box.addSpacer(5);
      splitBar(b.box, STAGES.map(([id, , alpha]) => ({ value: b.d.now(id) ?? 0, color: b.color(alpha) })), b.w);
      b.box.addSpacer();
      for (const [id, empty] of [["hrv", "No HRV yet"], ["eaten", "No food logged"]] as const) {
        const line = row(b.box, 6);
        icon(line, metricById(id).icon, 12, hue(metricById(id).hue));
        if (b.d.now(id) === null) small(line, empty, muted(), 12);
        else figure(line, format(id, b.d.now(id)), 16);
        if (id === "hrv") b.box.addSpacer(3);
      }
    },
  },
  sleep: {
    name: "Last night", group: "Sleep", about: "Time asleep and your sleep stages", sizes: [[2, 2], [4, 2]], plain: true,
    needs: () => ["sleep"],
    draw(b) {
      const top = heading(b, b.d.waiting("sleep") ? "Yesterday" : "Sleep", metricById("sleep").icon);
      refreshControl(top, b.d);
      const sleep = b.d.now("sleep");
      const show = (parent: WidgetContainer, size: number) => {
        if (sleep === null) small(parent, "No sleep yet", muted(), 17);
        else figure(parent, duration(sleep), size);
      };
      b.box.addSpacer();
      if (b.cols === 4) {
        const line = row(b.box);
        show(line, 40);
        line.addSpacer();
        barChart(column(line), buckets(b.d, "sleep", 7), b.hue, 140, b.h - 60, { labels: true });
      } else show(b.box, 34);
      b.box.addSpacer();
      const parts = STAGES.map(([id, name, alpha]) => ({ name, value: b.d.now(id) ?? 0, label: `${Math.floor((b.d.now(id) ?? 0) / 60)}:${pad((b.d.now(id) ?? 0) % 60)}`, color: b.color(alpha) }));
      splitBar(b.box, parts, b.w);
      if (sleep === null) return;
      b.box.addSpacer(6);
      legend(b.box, b.cols === 4 ? parts : parts.slice(0, 2));
    },
  },
  schedule: {
    name: "Sleep schedule", group: "Sleep", about: "When you slept each night this week", sizes: [[2, 2], [4, 2]],
    needs: () => ["bedtime", "wake"],
    draw(b) {
      const nights = b.d.days(7).map((day) => ({ day, start: b.d.on("bedtime", day), end: b.d.on("wake", day) }));
      const known = nights.flatMap(({ start, end }) => (start === null || end === null ? [] : [{ start, end }]));
      heading(b, "Sleep schedule", "bed.double.fill");
      b.box.addSpacer();
      if (!known.length) return void small(b.box, "No sleep yet");
      const first = Math.min(...known.map((n) => n.start));
      const last = Math.max(...known.map((n) => n.end));
      const [labelWidth, plot] = [16, b.h - 36];
      const line = row(b.box);
      const labels = column(line);
      labels.size = new Size(labelWidth, plot);
      for (const { day } of nights) {
        const cell = row(labels);
        cell.size = new Size(labelWidth, plot / 7);
        small(cell, dayName(day, "narrow"), day === b.d.today ? ink() : muted(), 9);
        cell.addSpacer();
      }
      const wide = b.w - labelWidth;
      drawing(line, wide, plot, b.hue, (pen) => { nights.forEach(({ start, end, day }, i) => {
        if (start === null || end === null) return;
        const x = (m: number) => ((m - first) / (last - first)) * wide;
        const thick = Math.min(10, plot / 7 - 3);
        pen.block(x(start), (i + 0.5) * (plot / 7) - thick / 2, x(end) - x(start), thick, thick / 2, day === b.d.today ? 1 : 0.4);
      }); });
      const foot = row(b.box);
      foot.addSpacer(labelWidth);
      small(foot, clockTime(first), muted(), 9);
      foot.addSpacer();
      small(foot, clockTime(last), muted(), 9);
    },
  },
  debt: {
    name: "Sleep debt", group: "Sleep", about: "Sleep you've missed in two weeks", sizes: [[2, 1], [2, 2]],
    needs: () => ["debt", "sleep"],
    draw(b) {
      const debt = b.d.now("debt");
      heading(b, "Sleep debt", metricById("debt").icon, "14 nights");
      b.box.addSpacer();
      if (debt === null) return void small(b.box, "Needs 7 nights");
      figure(b.box, duration(debt), b.rows === 2 ? 26 : 20);
      if (b.rows === 1) return;
      small(b.box, debt < 60 ? "You're caught up" : `Short of ${duration(SLEEP_GOAL)} a night`, muted(), 10);
      b.box.addSpacer();
      barChart(b.box, buckets(b.d, "sleep", 14), b.hue, b.w, b.h - 64, { goal: SLEEP_GOAL });
    },
  },
  tonight: {
    name: "Bedtime tonight", group: "Sleep", about: "When to sleep to get 8 hours and pay back some debt", sizes: [[2, 1]],
    needs: () => ["wake", "debt", "efficiency"],
    draw(b) {
      const wake = average(b.d.before("wake", addDays(b.d.today, 1), 14));
      heading(b, "Tonight", "bed.double.fill", wake === null ? null : `Up ${clockTime(Math.round(wake / 5) * 5)}`);
      b.box.addSpacer();
      if (wake === null) return void small(b.box, "No sleep yet");
      // Pay back a tenth of the debt a night, at most 45 minutes, and allow for time awake in bed.
      const extra = Math.min(45, (b.d.now("debt") ?? 0) / 10);
      const inBed = (SLEEP_GOAL + extra) / ((b.d.mean("efficiency", 14) ?? 92) / 100);
      figure(b.box, clockTime(Math.round((wake - inBed) / 5) * 5), 20);
    },
  },
  regularity: {
    name: "Bedtime regularity", group: "Sleep", about: "How steady your bedtime is", sizes: [[2, 1], [2, 2]],
    needs: () => ["regularity", "bedtime"],
    draw(b) {
      const value = b.d.now("regularity");
      heading(b, "Bedtime drift", metricById("regularity").icon, "14 nights");
      b.box.addSpacer();
      if (value === null) return void small(b.box, "Needs 7 nights");
      figure(b.box, `±${Math.round(value)} min`, b.rows === 2 ? 26 : 20);
      if (b.rows === 1) return;
      small(b.box, `Around ${clockTime(average(b.d.before("bedtime", addDays(b.d.today, 1), 14)) ?? 0)}`, muted(), 10);
      b.box.addSpacer();
      lineChart(b.box, buckets(b.d, "bedtime", 14), b.hue, b.w, b.h - 64);
    },
  },

  // ----- Body -----
  recovery: {
    name: "Recovery", group: "Body", about: "HRV, resting heart rate and sleep in one score, made by fitget", sizes: [[2, 1], [2, 2]],
    needs: () => ["recovery", "hrv", "restingHr", "sleep"],
    draw(b) {
      const exact = b.d.now("recovery");
      const score = exact === null ? null : Math.round(exact); // so the word always matches the number shown
      if (score === null) {
        heading(b, "Recovery", metricById("recovery").icon);
        b.box.addSpacer();
        return void small(b.box, b.d.before("recovery", b.d.today, 28).length ? "Waiting for last night" : "Needs a week of data");
      }
      const word = score >= 67 ? "Good to go" : score >= 45 ? "Steady day" : "Take it easy";
      if (b.rows === 1) {
        const line = row(b.box, 10);
        const inside = ring(line, score / 100, b.h - 2, 6, b.color());
        text(inside, `${score}`, Font.semiboldRoundedSystemFont(15));
        const side = column(line);
        small(side, "Recovery");
        return void paragraph(side, word, 14, ink(), 1);
      }
      heading(b, "Recovery", metricById("recovery").icon);
      b.box.addSpacer();
      const line = row(b.box);
      line.addSpacer();
      const inside = ring(line, score / 100, b.h - 44, 9, b.color());
      text(inside, `${score}`, Font.semiboldRoundedSystemFont(26));
      line.addSpacer();
      b.box.addSpacer();
      const foot = row(b.box);
      foot.addSpacer();
      small(foot, word, ink(), 12);
      foot.addSpacer();
    },
  },
  signals: {
    name: "Body signals", group: "Body", about: "Which vitals are outside your usual range today", sizes: [[2, 2], [4, 1], [4, 2]],
    needs: () => SIGNALS,
    draw(b) {
      const list = SIGNALS.map((id) => ({ id, value: b.d.now(id), z: unusual(b.d, id, b.d.dayOf(id)) }));
      const known = list.flatMap((s) => (s.z === null ? [] : [{ ...s, z: s.z }]));
      const outside = known.filter((s) => Math.abs(s.z) > 1.5);
      const summary = !known.length ? "No data yet" : outside.length ? `${outside.length} outside usual` : "All in your usual range";
      if (b.cols === 2) {
        heading(b, "Body signals", "stethoscope");
        b.box.addSpacer(3);
        paragraph(b.box, summary, 13, ink(), 1);
      } else heading(b, "Body signals", "stethoscope", summary);
      b.box.addSpacer();
      const plot = (parent: WidgetContainer, { z }: { z: number | null }, width: number) => { drawing(parent, width, 10, b.hue, (pen) => {
        pen.block(0, 3, width, 4, 2, 0.15);
        pen.block(width * 0.25, 3, width * 0.5, 4, 2, 0.35);
        if (z !== null) pen.dot(clamp(width / 2 + (z / 6) * width, 5, width - 5), 5, 5, 1);
      }); };
      if (b.rows === 1) {
        const line = row(b.box);
        list.forEach((s, i) => {
          if (i) line.addSpacer();
          const part = column(line);
          part.size = new Size(b.w / 5 - 6, 0);
          text(part, format(s.id, s.value), Font.semiboldRoundedSystemFont(12));
          plot(part, s, b.w / 5 - 6);
        });
        return;
      }
      for (const s of list) {
        const line = row(b.box);
        small(line, shortName(s.id), muted(), 10);
        line.addSpacer();
        if (b.cols === 4) { small(line, format(s.id, s.value), ink(), 11); line.addSpacer(8); }
        plot(line, s, b.w * 0.42);
        if (s !== list[list.length - 1]) b.box.addSpacer();
      }
    },
  },
  weight: {
    name: "Weight trend", group: "Body", about: "Smoothed weight and how fast it's moving", sizes: [[2, 2], [4, 2]],
    options: { range: rangeOption(90, [30, 90, 365]) }, needs: () => ["weight"],
    draw(b) {
      // Start a month early so the average has settled by the first day shown.
      const days = b.d.days(b.o.range + 30);
      let smooth: number | null = null;
      const list = days.map((day): Bucket => {
        const value = b.d.on("weight", day);
        if (value !== null) smooth = smooth === null ? value : smooth + 0.2 * (value - smooth);
        return { day, value: value === null ? null : smooth, current: false, label: "" };
      }).slice(30);
      const known = list.map((p) => p.value).filter((v) => v !== null);
      heading(b, "Weight", metricById("weight").icon, rangeName(b.o.range));
      b.box.addSpacer(2);
      if (known.length < 2) return void small(b.box, "Needs 2 weigh-ins");
      const latest = known[known.length - 1] ?? 0;
      figure(b.box, format("weight", latest), 22);
      small(b.box, `${difference("weight", ((latest - (known[0] ?? 0)) / b.o.range) * 7)} a week`, muted(), 10);
      b.box.addSpacer();
      lineChart(b.box, list, b.hue, b.w, b.h - 64);
    },
  },

  // ----- Activity -----
  rings: {
    name: "Three rings", group: "Activity", about: "Three goals side by side", sizes: [[2, 1], [4, 1], [4, 2]], plain: true,
    options: { metric: metricOption("steps", WITH_GOAL), second: metricOption("zone", WITH_GOAL), third: metricOption("sleep", WITH_GOAL) },
    draw(b) {
      const ids = [b.o.metric, b.o.second, b.o.third];
      const wide = b.cols === 4 && b.rows === 1;
      const side = Math.min(b.w / 3 - (wide ? 58 : 8), b.h - (b.rows === 2 ? 34 : 0));
      const line = row(b.box);
      line.size = new Size(b.w, b.h);
      ids.forEach((id, i) => {
        if (i) line.addSpacer();
        const value = b.d.now(id);
        const part = b.rows === 2 ? column(line) : row(line, 6);
        const inside = ring(part, value === null ? 0 : value / (metricById(id).goal ?? 1), side, b.rows === 2 ? 9 : 5, hue(metricById(id).hue));
        icon(inside, metricById(id).icon, b.rows === 2 ? 22 : 13, hue(metricById(id).hue));
        if (b.cols === 2) return;
        if (b.rows === 2) part.addSpacer(5);
        const words = column(part);
        words.size = new Size(b.rows === 2 ? side : b.w / 3 - side - 8, 0);
        text(words, format(id, value), Font.semiboldRoundedSystemFont(13));
        small(words, shortName(id), muted(), 10);
      });
    },
  },
  load: {
    name: "Training load", group: "Activity", about: "This week's effort against your last month", sizes: [[2, 1], [2, 2]],
    needs: () => ["load", "zone"],
    draw(b) {
      const load = b.d.now("load");
      heading(b, "Training load", metricById("load").icon);
      b.box.addSpacer();
      if (load === null) return void small(b.box, "Needs 2 weeks of activity");
      const word = load > 1.3 ? "Building fast" : load < 0.8 ? "Easing off" : "Steady";
      if (b.rows === 1) {
        const line = b.box.addStack();
        line.bottomAlignContent();
        figure(line, format("load", load), 20);
        line.addSpacer();
        return void small(line, word);
      }
      figure(b.box, format("load", load), 26);
      small(b.box, `${word}. 1.00× is your month`, muted(), 10);
      b.box.addSpacer();
      barChart(b.box, buckets(b.d, "zone", 30), b.hue, b.w, b.h - 64);
    },
  },
  workouts: {
    name: "Recent workouts", group: "Activity", about: "What you did and for how long", sizes: [[2, 1], [2, 2], [4, 2]],
    needs: () => ["workout"],
    draw(b) {
      const list = b.d.days(60).reverse().flatMap((day) => (b.d.raw("exercise", day) ?? []).map((w) => ({ ...w, day })));
      const week = sum(b.d.days(7).map((day) => b.d.on("workout", day) ?? 0));
      heading(b, "Workouts", metricById("workout").icon, b.cols === 4 ? `${duration(week)} in 7 days` : `7 d ${duration(week)}`);
      if (!list.length) { b.box.addSpacer(); return void small(b.box, "None in 60 days"); }
      for (const { name, minutes, day } of list.slice(0, b.rows === 1 ? 1 : 3)) {
        b.box.addSpacer();
        const line = row(b.box);
        const words = column(line);
        small(words, name.charAt(0).toUpperCase() + name.slice(1), ink(), 12);
        small(words, day === b.d.today ? "Today" : `${dayName(day)} ${civil(day).day}`, muted(), 9);
        line.addSpacer();
        figure(line, duration(minutes), 14);
      }
    },
  },

  // ----- Food -----
  macros: {
    name: "Macros", group: "Food", about: "Calories and the protein, carb and fat split", sizes: [[2, 1], [2, 2], [4, 1]],
    options: { goal: { kind: "number", value: metricById("eaten").goal, unit: "kcal" } }, needs: () => ["eaten"],
    draw(b) {
      const food = b.d.raw("nutrition-log", b.d.today);
      heading(b, "Food", metricById("eaten").icon, food ? `Goal ${plain(b.o.goal ?? 0)}` : null);
      b.box.addSpacer();
      if (!food) return void small(b.box, "No food logged");
      // Calories per gram: protein 4, carbs 4, fat 9.
      const parts = ([["Protein", food.protein, 4, 1], ["Carbs", food.carbs, 4, 0.6], ["Fat", food.fat, 9, 0.3]] as [string, number, number, number][])
        .map(([name, grams, energy, alpha]) => ({ name, value: grams * energy, label: `${plain(grams)} g`, color: b.color(alpha) }));
      figure(b.box, `${plain(food.kcal)} kcal`, b.rows === 2 ? 26 : 18);
      b.box.addSpacer(b.rows === 2 ? null : 4);
      splitBar(b.box, parts, b.w, b.rows === 2 ? 8 : 5);
      if (b.rows === 1) return;
      for (const { name, label, color } of parts) {
        b.box.addSpacer(3);
        const line = row(b.box, 5);
        bar(line, 6, 6, color);
        small(line, name);
        line.addSpacer();
        small(line, label, ink());
      }
    },
  },
  energy: {
    name: "Energy balance", group: "Food", about: "Eaten against burned, day by day", sizes: [[2, 1], [2, 2], [4, 2]],
    needs: () => ["balance", "eaten", "burned"],
    draw(b) {
      const mean = b.d.mean("balance", 7);
      heading(b, "Energy balance", metricById("balance").icon, b.rows === 2 ? "7 days" : null);
      b.box.addSpacer(b.rows === 2 ? 2 : null);
      if (mean === null) return void small(b.box, "Needs food and activity");
      if (b.rows === 1) {
        const line = b.box.addStack();
        line.bottomAlignContent();
        figure(line, format("balance", mean), 18);
        line.addSpacer();
        return void small(line, "a day", muted(), 10);
      }
      figure(b.box, format("balance", mean), 22);
      small(b.box, mean < 0 ? "a day, under what you burn" : "a day, over what you burn", muted(), 10);
      b.box.addSpacer();
      const days = b.d.days(b.cols === 4 ? 14 : 7);
      const values = days.map((day) => b.d.on("balance", day));
      const top = Math.max(...values.map((v) => Math.abs(v ?? 0)), 1);
      const plot = b.h - 64;
      const slot = b.w / days.length;
      drawing(b.box, b.w, plot, b.hue, (pen) => {
        pen.block(0, plot / 2 - 0.5, b.w, 1, 0, 0.4);
        values.forEach((value, i) => {
          if (value === null) return;
          const tall = Math.max(2, (Math.abs(value) / top) * (plot / 2 - 2));
          pen.block(i * slot + slot * 0.18, value > 0 ? plot / 2 - 1 - tall : plot / 2 + 1, slot * 0.64, tall, 3, days[i] === b.d.today ? 1 : 0.45);
        });
      });
    },
  },
  proteinWeight: {
    name: "Protein by weight", group: "Food", about: "Grams of protein for each kilogram you weigh", sizes: [[2, 1]],
    needs: () => ["protein", "weight"],
    draw(b) {
      const weight = b.d.before("weight", addDays(b.d.today, 1), 90).pop() ?? null;
      const protein = b.d.mean("protein", 7);
      heading(b, "Protein", metricById("protein").icon, "7-day average");
      b.box.addSpacer();
      if (weight === null || protein === null) return void small(b.box, weight === null ? "Needs your weight" : "No food logged");
      figure(b.box, `${plain(protein / weight, 1)} g/kg`, 20);
    },
  },

  // ----- Extras -----
  updated: {
    name: "Refresh", group: "Overview", about: "When data was last fetched. Tap it to fetch again", sizes: [[1, 1], [2, 1]], plain: true,
    needs: () => [],
    draw(b) {
      b.box.addSpacer();
      refreshControl(b.box, b.d);
      b.box.addSpacer();
    },
  },
};

/** A block by id. checkDesign() has already turned away designs with unknown blocks. */
export function blockById(id: string): Block {
  const found = BLOCKS[id];
  if (!found) throw new Error(`fitget has no block called "${id}".`);
  return found;
}

export const TABLES: Record<string, string[]> = {
  Overview: ["sleep", "hrv", "restingHr", "steps", "eaten", "recovery", "zone", "burned", "weight"],
  Sleep: ["sleep", "deep", "rem", "efficiency", "debt", "bedtime", "wake", "awake", "regularity"],
  Body: ["recovery", "hrv", "restingHr", "breathing", "spo2", "skinTemp", "vo2max", "weight", "bodyFat"],
  Activity: ["steps", "zone", "active", "distance", "load", "workout", "burned", "floors", "sitting"],
  Food: ["eaten", "protein", "carbs", "fat", "balance", "fiber", "sugar", "water", "caffeine"],
};
export const CHANGE_METRICS = ["sleep", "deep", "hrv", "restingHr", "steps", "zone", "eaten", "protein", "bedtime"];
export const SIGNALS = ["hrv", "restingHr", "breathing", "skinTemp", "spo2"];

/** An item's options with defaults filled in. */
export function optionsOf({ block, options = {} }: Pick<Item, "block" | "options">): Options {
  const chosen: Record<string, string | number | undefined> = options;
  const values = Object.entries(blockById(block).options ?? {}).flatMap(([key, { value }]) => {
    const v = chosen[key] ?? value;
    return v === undefined ? [] : [[key, v]];
  });
  return Object.fromEntries(options.color ? [...values, ["color", options.color]] : values) as Options;
}

export function metricsOf(item: Item): string[] {
  const block = blockById(item.block);
  const o = optionsOf(item);
  const picked = Object.entries(block.options ?? {}).filter(([, { kind }]) => kind === "metric").map(([key]) => (o as unknown as Record<string, string>)[key] ?? "").filter((id) => id !== "");
  return [...(block.needs?.(o) ?? []), ...picked];
}
export const typesFor = (design: Design): TypeId[] => [...new Set(design.items.flatMap(metricsOf).flatMap((id) => metricById(id).needs))];

export const BLOCK_HUES: Record<string, HueName> = { today: "violet", sleep: "violet", schedule: "violet", debt: "magenta", tonight: "violet", regularity: "violet", recovery: "green", signals: "aqua", weight: "aqua", load: "green", workouts: "green", macros: "orange", energy: "orange", proteinWeight: "orange", link: "blue" };
export function hueOf(item: Item): HueName {
  const o = optionsOf(item);
  return o.color ?? BLOCK_HUES[item.block] ?? (o.metric ? metricById(o.metric).hue : "violet");
}
