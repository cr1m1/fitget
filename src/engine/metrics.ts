import { sum, type TypeId, type Values } from "./datatypes";
import { addDays, type Day, today } from "./dates";
import type { Histories } from "./history";
import { now } from "./host";
import type { HueName } from "./palette";

// ---------- Metrics ----------
// at(d, day) returns a number or null. `total` metrics keep growing until the day ends.
// better: 1 when more is good, -1 when less is good, 0 when neither.

export type Unit = "duration" | "clock" | "%" | "ms" | "bpm" | "/min" | "°C" | "" | "km" | "min" | "kcal" | "g" | "mg" | "ml" | "kg" | "×";
export interface Metric {
  name: string; short?: string; icon: string; hue: HueName; unit: Unit; better: 1 | 0 | -1;
  goal?: number; decimals?: number; signed?: boolean; total?: boolean; derived?: string;
  needs: TypeId[];
  at: (d: HealthData, day: Day) => number | null;
}

export const average = (list: number[]) => (list.length ? sum(list) / list.length : null);
/** The standard deviation, or 0 for an empty list. */
export const spread = (list: number[]) => (list.length ? Math.sqrt(average(list.map((v) => (v - (average(list) ?? 0)) ** 2)) ?? 0) : 0);
export const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
export function from<K extends TypeId>(type: K, get?: (value: Values[K]) => number): Pick<Metric, "needs" | "at"> {
  return { needs: [type], at: (d, day) => { const v = d.raw(type, day); return v === null ? null : get ? get(v) : (v as number); } };
}

/** How far a day is from the four weeks before it, in standard deviations. */
export function unusual(d: HealthData, id: string, day: Day) {
  const value = d.on(id, day);
  const earlier = d.before(id, day, 28);
  if (value === null || earlier.length < 7) return null;
  return (value - (average(earlier) ?? 0)) / Math.max(spread(earlier), Math.abs(average(earlier) ?? 0) * 0.01, 0.05);
}

export const SLEEP_GOAL = 480;
export const METRICS: Record<string, Metric> = {
  sleep: { name: "Sleep", icon: "moon.fill", hue: "violet", unit: "duration", goal: SLEEP_GOAL, better: 1, ...from("sleep", (v) => v.asleep) },
  deep: { name: "Deep sleep", icon: "moon.stars.fill", hue: "violet", unit: "duration", goal: 90, better: 1, ...from("sleep", (v) => v.deep) },
  rem: { name: "REM sleep", icon: "sparkles", hue: "violet", unit: "duration", goal: 100, better: 1, ...from("sleep", (v) => v.rem) },
  light: { name: "Light sleep", icon: "moon", hue: "violet", unit: "duration", goal: 240, better: 0, ...from("sleep", (v) => v.light) },
  awake: { name: "Awake at night", icon: "eye.fill", hue: "magenta", unit: "duration", goal: 30, better: -1, ...from("sleep", (v) => v.awake) },
  efficiency: { name: "Sleep efficiency", icon: "gauge.with.needle", hue: "violet", unit: "%", goal: 90, better: 1, ...from("sleep", (v) => (100 * v.asleep) / (v.asleep + v.awake)) },
  bedtime: { name: "Bedtime", icon: "bed.double.fill", hue: "violet", unit: "clock", better: 0, ...from("sleep", (v) => v.start) },
  wake: { name: "Wake-up", icon: "sunrise.fill", hue: "yellow", unit: "clock", better: 0, ...from("sleep", (v) => v.end) },
  hrv: { name: "HRV", icon: "waveform.path.ecg", hue: "aqua", unit: "ms", goal: 45, better: 1, ...from("daily-heart-rate-variability") },
  restingHr: { name: "Resting heart rate", short: "Resting HR", icon: "heart.fill", hue: "red", unit: "bpm", goal: 60, better: -1, ...from("daily-resting-heart-rate") },
  breathing: { name: "Breathing rate", short: "Breathing", icon: "lungs.fill", hue: "blue", unit: "/min", decimals: 1, better: 0, ...from("daily-respiratory-rate") },
  spo2: { name: "Blood oxygen", icon: "drop.fill", hue: "red", unit: "%", decimals: 1, better: 1, ...from("daily-oxygen-saturation") },
  skinTemp: { name: "Skin temperature", short: "Skin temp", icon: "thermometer.medium", hue: "orange", unit: "°C", decimals: 1, signed: true, better: 0, ...from("daily-sleep-temperature-derivations") },
  vo2max: { name: "VO₂ max", icon: "wind", hue: "green", unit: "", decimals: 1, goal: 45, better: 1, ...from("daily-vo2-max") },
  steps: { name: "Steps", icon: "figure.walk", hue: "blue", unit: "", goal: 8000, better: 1, total: true, ...from("steps") },
  distance: { name: "Distance", icon: "map.fill", hue: "blue", unit: "km", decimals: 1, goal: 6, better: 1, total: true, ...from("distance") },
  floors: { name: "Floors", icon: "figure.stairs", hue: "blue", unit: "", goal: 10, better: 1, total: true, ...from("floors") },
  zone: { name: "Zone minutes", icon: "bolt.heart.fill", hue: "green", unit: "min", goal: 22, better: 1, total: true, ...from("active-zone-minutes") },
  active: { name: "Active minutes", icon: "figure.run", hue: "green", unit: "min", goal: 30, better: 1, total: true, ...from("active-minutes") },
  sitting: { name: "Sitting", icon: "chair.fill", hue: "magenta", unit: "duration", goal: 600, better: -1, total: true, ...from("sedentary-period") },
  workout: { name: "Workouts", icon: "dumbbell.fill", hue: "green", unit: "min", goal: 30, better: 1, total: true, needs: ["exercise"], at: (d, day) => (d.covers("exercise", day) ? sum((d.raw("exercise", day) ?? []).map((w) => w.minutes)) : null) },
  burned: { name: "Calories burned", short: "Burned", icon: "flame.fill", hue: "red", unit: "kcal", goal: 2400, better: 0, total: true, ...from("total-calories") },
  activeKcal: { name: "Active calories", icon: "flame", hue: "red", unit: "kcal", goal: 500, better: 1, total: true, ...from("active-energy-burned") },
  eaten: { name: "Calories eaten", short: "Food", icon: "fork.knife", hue: "orange", unit: "kcal", goal: 2000, better: 0, total: true, ...from("nutrition-log", (v) => v.kcal) },
  protein: { name: "Protein", icon: "fish.fill", hue: "orange", unit: "g", goal: 120, better: 1, total: true, ...from("nutrition-log", (v) => v.protein) },
  carbs: { name: "Carbs", icon: "leaf.fill", hue: "yellow", unit: "g", goal: 230, better: 0, total: true, ...from("nutrition-log", (v) => v.carbs) },
  fat: { name: "Fat", icon: "drop.circle.fill", hue: "magenta", unit: "g", goal: 70, better: 0, total: true, ...from("nutrition-log", (v) => v.fat) },
  fiber: { name: "Fiber", icon: "carrot.fill", hue: "green", unit: "g", goal: 30, better: 1, total: true, ...from("nutrition-log", (v) => v.fiber) },
  sugar: { name: "Sugar", icon: "birthday.cake.fill", hue: "magenta", unit: "g", goal: 50, better: -1, total: true, ...from("nutrition-log", (v) => v.sugar) },
  sodium: { name: "Sodium", icon: "circle.grid.3x3.fill", hue: "blue", unit: "mg", goal: 2300, better: -1, total: true, ...from("nutrition-log", (v) => v.sodium) },
  caffeine: { name: "Caffeine", icon: "cup.and.saucer.fill", hue: "orange", unit: "mg", goal: 400, better: -1, total: true, ...from("nutrition-log", (v) => v.caffeine) },
  water: { name: "Water", icon: "waterbottle.fill", hue: "blue", unit: "ml", goal: 2000, better: 1, total: true, ...from("hydration-log") },
  weight: { name: "Weight", icon: "scalemass.fill", hue: "aqua", unit: "kg", decimals: 1, better: 0, ...from("weight") },
  bodyFat: { name: "Body fat", icon: "percent", hue: "aqua", unit: "%", decimals: 1, better: 0, ...from("body-fat") },
  // Worked out here. Google Health doesn't show these.
  balance: {
    name: "Calorie balance", icon: "plusminus", hue: "orange", unit: "kcal", signed: true, better: 0, total: true, derived: "Calories eaten minus calories burned",
    needs: ["nutrition-log", "total-calories"], at: (d, day) => { const [i, o] = [d.on("eaten", day), d.on("burned", day)]; return i === null || o === null ? null : i - o; },
  },
  recovery: {
    name: "Recovery", icon: "battery.100percent", hue: "green", unit: "%", goal: 70, better: 1, derived: "HRV (40%) and resting heart rate (25%) against your last four weeks, plus sleep against 8 hours (35%)",
    needs: ["sleep", "daily-heart-rate-variability", "daily-resting-heart-rate"],
    at: (d, day) => {
      const [hrv, heart, sleep] = [unusual(d, "hrv", day), unusual(d, "restingHr", day), d.on("sleep", day)];
      if (hrv === null || heart === null || sleep === null) return null;
      const part = (z: number) => clamp(60 + 20 * z, 0, 100);
      return 0.4 * part(hrv) + 0.25 * part(-heart) + 0.35 * clamp((100 * sleep) / SLEEP_GOAL, 0, 100);
    },
  },
  debt: {
    name: "Sleep debt", icon: "hourglass", hue: "magenta", unit: "duration", better: -1, derived: "Sleep missed against 8 hours a night over 14 days, less any extra sleep",
    needs: ["sleep"], at: (d, day) => { const nights = d.before("sleep", addDays(day, 1), 14); return nights.length < 7 ? null : Math.max(0, sum(nights.map((v) => SLEEP_GOAL - v))); },
  },
  regularity: {
    name: "Bedtime drift", icon: "metronome.fill", hue: "violet", unit: "min", better: -1, derived: "How much your bedtime varies over 14 nights (standard deviation)",
    needs: ["sleep"], at: (d, day) => { const nights = d.before("bedtime", addDays(day, 1), 14); return nights.length < 7 ? null : spread(nights); },
  },
  load: {
    name: "Training load", icon: "chart.line.uptrend.xyaxis", hue: "green", unit: "×", decimals: 2, better: 0, derived: "Average daily zone minutes this week divided by the last four weeks. 1.00 means steady",
    needs: ["active-zone-minutes"], at: (d, day) => {
      const month = d.before("zone", day, 28);
      return month.length < 14 || !average(month) ? null : (average(d.before("zone", day, 7)) ?? 0) / (average(month) ?? 1);
    },
  },
};

/** A metric by id. Ids come from designs and the catalog, so an unknown one is a bug, not bad data. */
export function metricById(id: string): Metric {
  const found = METRICS[id];
  if (!found) throw new Error(`fitget has no metric called "${id}".`);
  return found;
}

/** Everything blocks read: values by metric and day, with gaps as null. */
export class HealthData {
  readonly history: Histories;
  readonly today: Day;
  readonly fetchedAt: number;
  private readonly cache: Record<string, Record<Day, number | null>> = {};
  constructor(history: Histories, day: Day = today()) {
    this.history = history;
    this.today = day;
    const times = Object.values(history).map((h) => h.fetchedAt);
    this.fetchedAt = times.length ? Math.min(...times) : now();
  }
  covers(type: TypeId, day: Day) { return this.history[type] !== undefined && day >= this.history[type].since; }
  raw<K extends TypeId>(type: K, day: Day): Values[K] | null { return (this.history[type])?.days[day] ?? null; }
  on(id: string, day: Day): number | null {
    const cache = (this.cache[id] ??= {});
    const known = cache[day];
    return known !== undefined ? known : (cache[day] = metricById(id).at(this, day));
  }
  /**
   * Today's value. Sleep and vitals only arrive once you wake up, so until then this is yesterday's.
   * Running totals such as steps start again at midnight, so they never fall back.
   */
  now(id: string) { return this.on(id, this.dayOf(id)); }
  /** The day now() reads. */
  dayOf(id: string): Day {
    const yesterday = addDays(this.today, -1);
    return !metricById(id).total && this.on(id, this.today) === null && this.on(id, yesterday) !== null ? yesterday : this.today;
  }
  /** Whether now() is still showing yesterday. */
  waiting(id: string) { return this.dayOf(id) !== this.today; }
  /** The last n days, oldest first, ending today. */
  days(n: number) { return Array.from({ length: n }, (_, i) => addDays(this.today, i - n + 1)); }
  series(id: string, n: number) { return this.days(n).map((day) => this.on(id, day)); }
  /** Known values in the n days before a day. */
  before(id: string, day: Day, n: number) {
    const values: number[] = [];
    for (let i = n; i > 0; i--) { const v = this.on(id, addDays(day, -i)); if (v !== null) values.push(v); }
    return values;
  }
  /** The average of the last n finished days, skipping the last `skip`. */
  mean(id: string, n: number, skip = 0) { return average(this.before(id, addDays(this.today, metricById(id).total ? -skip : 1 - skip), n)); }
  usual(id: string) { const values = this.before(id, this.today, 28); return values.length < 3 ? null : average(values); }
}
