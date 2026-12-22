import { addDays, civil, type CivilDate, type Day, earlier, iso, MINUTE } from "./dates";
import { HEALTH, send } from "./google";

// ---------- Data types ----------
// points: one record per reading. totals: one record per day, added up by Google.
// `span` is the longest range Google accepts in one request.

/** One night: minutes in each stage, and bedtime and wake-up as minutes from the wake-up day's midnight. */
export interface Night { asleep: number; deep: number; rem: number; light: number; awake: number; start: number; end: number; longest: number }
export interface Food { kcal: number; carbs: number; fat: number; protein: number; fiber: number; sugar: number; sodium: number; caffeine: number }
export interface Workout { name: string; minutes: number }

/** What fitget keeps for one day of each type. */
export interface Values {
  sleep: Night;
  exercise: Workout[];
  "nutrition-log": Food;
  "daily-heart-rate-variability": number;
  "daily-resting-heart-rate": number;
  "daily-respiratory-rate": number;
  "daily-oxygen-saturation": number;
  "daily-sleep-temperature-derivations": number;
  "daily-vo2-max": number;
  steps: number;
  distance: number;
  floors: number;
  "active-zone-minutes": number;
  "active-minutes": number;
  "sedentary-period": number;
  "total-calories": number;
  "active-energy-burned": number;
  "hydration-log": number;
  weight: number;
  "body-fat": number;
}
export type TypeId = keyof Values;

// The shapes Google sends (Google Health API v4), only as far as fitget reads them.
export interface Interval { startTime: string; endTime: string; startUtcOffset?: string; endUtcOffset?: string }
export interface SleepPoint { sleep: { interval: Interval; summary?: { minutesAsleep?: string; stagesSummary?: { type: string; minutes?: string }[] } } }
export interface ExercisePoint { exercise: { interval: Interval; displayName?: string; exerciseType?: string; activeDuration?: string } }
export type DailyPoint = Record<string, ({ date: CivilDate } & Record<string, unknown>) | undefined>;
export type RollupPoint = { civilStartTime: { date: CivilDate } } & Record<string, Record<string, unknown> | undefined>;
export interface FoodLog {
  energy?: { kcalSum?: number }; totalCarbohydrate?: { gramsSum?: number }; totalFat?: { gramsSum?: number };
  nutrients?: { nutrient: string; quantity: { gramsSum?: number } }[];
}

export interface PointsType<K extends TypeId> { kind: "points"; field: string; span: number; read: (point: never) => Partial<Record<Day, Values[K] | null>>; join?: (a: Values[K], b: Values[K]) => Values[K] }
export interface TotalsType<K extends TypeId> { kind: "totals"; span: number; read: (point: RollupPoint) => Values[K] | null; join?: undefined }
export type DataType<K extends TypeId> = PointsType<K> | TotalsType<K>;

export const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
export const seconds = (duration: string | undefined) => parseFloat(duration ?? "0");
export const num = (value: unknown) => (typeof value === "number" ? value : null);

export function daily(field: string, key: string, read: (value: Record<string, unknown>) => number | null) {
  return {
    kind: "points" as const, field: `${field}.date`, span: 400,
    read: (point: DailyPoint): Partial<Record<Day, number | null>> => { const value = point[key]; return value ? { [iso(value.date)]: read(value) } : {}; },
  };
}
export function totals<T>(key: string, read: (value: Record<string, unknown>) => T | null, span = 90) {
  return { kind: "totals" as const, span, read: (point: RollupPoint) => { const value = point[key]; return value ? read(value) : null; } };
}
export const count = (value: unknown) => Number(value ?? 0);

/** A local day and the minutes since its midnight. Google omits its documented civil times, so apply the UTC offset. */
export function localTime(time: string, offset: string | undefined) {
  const at = Date.parse(time) + seconds(offset) * 1000;
  return { day: new Date(at).toISOString().slice(0, 10), at };
}

export function readNight({ sleep }: SleepPoint): Partial<Record<Day, Night>> {
  const asleep = Number(sleep.summary?.minutesAsleep ?? 0);
  if (!asleep) return {};
  const { startTime, startUtcOffset, endTime, endUtcOffset } = sleep.interval;
  const end = localTime(endTime, endUtcOffset);
  const midnight = Date.parse(end.day);
  const stage = (type: string) => sum((sleep.summary?.stagesSummary ?? []).filter((s) => s.type === type).map((s) => Number(s.minutes ?? 0)));
  return {
    [end.day]: {
      asleep, deep: stage("DEEP"), rem: stage("REM"), light: stage("LIGHT"), awake: stage("AWAKE"),
      // Minutes from the wake-up day's midnight, so an evening bedtime is negative.
      start: Math.round((localTime(startTime, startUtcOffset).at - midnight) / MINUTE),
      end: Math.round((end.at - midnight) / MINUTE),
      longest: asleep,
    },
  };
}

/** Split nights and naps add up. Bedtime and wake-up come from the longest session. */
export function joinNights(a: Night, b: Night): Night {
  const main = a.longest >= b.longest ? a : b;
  return {
    start: main.start, end: main.end, longest: main.longest,
    asleep: a.asleep + b.asleep, deep: a.deep + b.deep, rem: a.rem + b.rem, light: a.light + b.light, awake: a.awake + b.awake,
  };
}

export function readFood(log: FoodLog): Food | null {
  if (log.energy?.kcalSum === undefined) return null;
  const grams = (name: string) => log.nutrients?.find((n) => n.nutrient === name)?.quantity.gramsSum ?? 0;
  return {
    kcal: log.energy.kcalSum, carbs: log.totalCarbohydrate?.gramsSum ?? 0, fat: log.totalFat?.gramsSum ?? 0,
    protein: grams("PROTEIN"), fiber: grams("DIETARY_FIBER"), sugar: grams("SUGAR"), sodium: grams("SODIUM") * 1000, caffeine: grams("CAFFEINE") * 1000,
  };
}

export function readWorkout({ exercise: e }: ExercisePoint): Partial<Record<Day, Workout[]>> {
  return {
    [localTime(e.interval.startTime, e.interval.startUtcOffset).day]: [{
      name: e.displayName || (e.exerciseType ?? "Workout").toLowerCase().replaceAll("_", " "),
      minutes: Math.round((e.activeDuration ? seconds(e.activeDuration) * 1000 : Date.parse(e.interval.endTime) - Date.parse(e.interval.startTime)) / MINUTE),
    }],
  };
}

export const TYPES: { [K in TypeId]: DataType<K> } = {
  sleep: { kind: "points", field: "sleep.interval.civil_end_time", span: 400, read: readNight, join: joinNights },
  exercise: { kind: "points", field: "exercise.interval.civil_start_time", span: 400, read: readWorkout, join: (a, b) => [...a, ...b] },
  "daily-heart-rate-variability": daily("daily_heart_rate_variability", "dailyHeartRateVariability", (v) => num(v.averageHeartRateVariabilityMilliseconds)),
  "daily-resting-heart-rate": daily("daily_resting_heart_rate", "dailyRestingHeartRate", (v) => Number(v.beatsPerMinute)),
  "daily-respiratory-rate": daily("daily_respiratory_rate", "dailyRespiratoryRate", (v) => num(v.breathsPerMinute)),
  "daily-oxygen-saturation": daily("daily_oxygen_saturation", "dailyOxygenSaturation", (v) => num(v.averagePercentage)),
  "daily-sleep-temperature-derivations": daily("daily_sleep_temperature_derivations", "dailySleepTemperatureDerivations",
    (v) => { const [nightly, baseline] = [num(v.nightlyTemperatureCelsius), num(v.baselineTemperatureCelsius)]; return nightly === null || baseline === null ? null : nightly - baseline; }),
  "daily-vo2-max": daily("daily_vo2_max", "dailyVo2Max", (v) => num(v.vo2Max)),
  steps: totals("steps", (v) => count(v.countSum)),
  distance: totals("distance", (v) => count(v.millimetersSum) / 1e6),
  floors: totals("floors", (v) => count(v.countSum)),
  "active-zone-minutes": totals("activeZoneMinutes", (v) => sum(Object.values(v).map(Number))),
  "active-minutes": totals("activeMinutes", (v) => sum(((v.activeMinutesRollupByActivityLevel ?? []) as { activityLevel: string; activeMinutesSum?: string }[]).filter((l) => l.activityLevel !== "LIGHT").map((l) => count(l.activeMinutesSum))), 14),
  "sedentary-period": totals("sedentaryPeriod", (v) => seconds(v.durationSum as string | undefined) / 60),
  "total-calories": totals("totalCalories", (v) => num(v.kcalSum), 14),
  "active-energy-burned": totals("activeEnergyBurned", (v) => num(v.kcalSum)),
  "nutrition-log": totals("nutritionLog", (v) => readFood(v)),
  "hydration-log": totals("hydrationLog", (v) => num((v.amountConsumed as { millilitersSum?: number } | undefined)?.millilitersSum)),
  weight: totals("weight", (v) => { const grams = num(v.weightGramsAvg); return grams ? grams / 1000 : null; }),
  "body-fat": totals("bodyFat", (v) => num(v.bodyFatPercentageAvg)),
};

/** Every day of one type from `start` up to, not including, `end`. */
export async function fetchDays<K extends TypeId>(type: K, start: Day, end: Day, headers: Record<string, string>): Promise<Record<Day, Values[K]>> {
  const spec: DataType<K> = TYPES[type];
  const days: Record<Day, Values[K]> = {};
  const add = (found: Partial<Record<Day, Values[K] | null>>) => {
    for (const [day, value] of Object.entries(found)) {
      if (value === null || value === undefined) continue;
      const before = days[day];
      days[day] = spec.join && before !== undefined ? spec.join(before, value) : value;
    }
  };
  for (let from = start; from < end; from = addDays(from, spec.span)) {
    const to = earlier(addDays(from, spec.span), end);
    let pageToken: string | undefined;
    do {
      if (spec.kind === "points") {
        const filter = `${spec.field} >= "${from}" AND ${spec.field} < "${to}"`;
        const next = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
        const page = await send<{ dataPoints?: never[]; nextPageToken?: string }>(`${HEALTH}/${type}/dataPoints:reconcile?filter=${encodeURIComponent(filter)}${next}`, { headers });
        for (const point of page.dataPoints ?? []) add(spec.read(point));
        pageToken = page.nextPageToken;
      } else {
        const body = { range: { start: { date: civil(from) }, end: { date: civil(to) } }, ...(pageToken && { pageToken }) };
        const page = await send<{ rollupDataPoints?: RollupPoint[]; nextPageToken?: string }>(`${HEALTH}/${type}/dataPoints:dailyRollUp`, { method: "POST", headers, body: JSON.stringify(body) });
        for (const point of page.rollupDataPoints ?? []) add({ [iso(point.civilStartTime.date)]: spec.read(point) });
        pageToken = page.nextPageToken;
      }
    } while (pageToken);
  }
  return days;
}
