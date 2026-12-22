// Loads fitget.js the way Scriptable does, on the stand-in in designer/shim.js.
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
// FITGET=min tests the one-line copy that people paste.
const source = read(process.env.FITGET === "min" ? "../fitget.min.js" : "../fitget.js");
export const createScriptable = new Function(`${read("../designer/shim.js")}; return createScriptable;`)();
export const sampleHistory = new Function(`${read("../designer/sample.js")}; return sampleHistory;`)();
const AsyncFunction = (async () => {}).constructor;

export async function run(options) {
  const { globals, out } = createScriptable(options);
  await new AsyncFunction(...Object.keys(globals), source)(...Object.values(globals));
  return out;
}

/** The engine's own functions, as the web designer gets them. */
export async function engine(options) {
  const { globals } = createScriptable(options);
  let api;
  await new AsyncFunction(...Object.keys(globals), "fitgetHost", source)(...Object.values(globals), (exports) => { api = exports; });
  return api;
}

const api = await engine();

export const texts = (node) => (node.type === "text" ? [node.value] : (node.children ?? []).flatMap(texts));
export const encode = (design) => Buffer.from(JSON.stringify(api.packDesign(design))).toString("base64url");
export const login = (expiresIn = 3600_000) => ({ "fitget.login": JSON.stringify({ clientId: "id", clientSecret: "secret", refreshToken: "refresh-1", accessToken: "access-1", expiresAt: Date.now() + expiresIn }) });

const OFFSET = 21600; // UTC+6
const civil = (day) => { const [year, month, date] = day.split("-").map(Number); return { year, month, day: date }; };
const at = (day, minutes) => new Date(Date.parse(day) + minutes * 60_000 - OFFSET * 1000).toISOString();
const offsets = { startUtcOffset: `${OFFSET}s`, endUtcOffset: `${OFFSET}s` };
const stage = (type, minutes) => ({ type, minutes: String(minutes), count: "3" });

// Turns stored values back into the shapes Google sends. Sleep and food match real responses from
// 21 December 2026. The others follow Google's published API schema.
export const night = (day, v) => ({ sleep: { interval: { startTime: at(day, v.start), endTime: at(day, v.end), ...offsets }, summary: { minutesAsleep: String(v.asleep), stagesSummary: [stage("AWAKE", v.awake), stage("LIGHT", v.light), stage("DEEP", v.deep), stage("REM", v.rem)] } } });
const RAW = {
  sleep: (day, v) => [night(day, v)],
  exercise: (day, v) => v.map((w) => ({ exercise: { displayName: w.name, exerciseType: "RUNNING", activeDuration: `${w.minutes * 60}s`, interval: { startTime: at(day, 1080), endTime: at(day, 1080 + w.minutes), ...offsets } } })),
  "daily-heart-rate-variability": (day, v) => [{ dailyHeartRateVariability: { date: civil(day), averageHeartRateVariabilityMilliseconds: v } }],
  "daily-resting-heart-rate": (day, v) => [{ dailyRestingHeartRate: { date: civil(day), beatsPerMinute: String(v) } }],
  "daily-respiratory-rate": (day, v) => [{ dailyRespiratoryRate: { date: civil(day), breathsPerMinute: v } }],
  "daily-oxygen-saturation": (day, v) => [{ dailyOxygenSaturation: { date: civil(day), averagePercentage: v } }],
  "daily-sleep-temperature-derivations": (day, v) => [{ dailySleepTemperatureDerivations: { date: civil(day), nightlyTemperatureCelsius: 34 + v, baselineTemperatureCelsius: 34 } }],
  "daily-vo2-max": (day, v) => [{ dailyVo2Max: { date: civil(day), vo2Max: v } }],
  steps: (v) => ({ steps: { countSum: String(v) } }),
  distance: (v) => ({ distance: { millimetersSum: String(Math.round(v * 1e6)) } }),
  floors: (v) => ({ floors: { countSum: String(v) } }),
  "active-zone-minutes": (v) => ({ activeZoneMinutes: { sumInFatBurnHeartZone: String(v), sumInCardioHeartZone: "0", sumInPeakHeartZone: "0" } }),
  "active-minutes": (v) => ({ activeMinutes: { activeMinutesRollupByActivityLevel: [{ activityLevel: "LIGHT", activeMinutesSum: "99" }, { activityLevel: "MODERATE", activeMinutesSum: String(v) }] } }),
  "sedentary-period": (v) => ({ sedentaryPeriod: { durationSum: `${v * 60}s` } }),
  "total-calories": (v) => ({ totalCalories: { kcalSum: v } }),
  "active-energy-burned": (v) => ({ activeEnergyBurned: { kcalSum: v } }),
  "hydration-log": (v) => ({ hydrationLog: { amountConsumed: { millilitersSum: v } } }),
  weight: (v) => ({ weight: { weightGramsAvg: v * 1000 } }),
  "body-fat": (v) => ({ bodyFat: { bodyFatPercentageAvg: v } }),
  "nutrition-log": (v) => ({ nutritionLog: { energy: { kcalSum: v.kcal }, totalCarbohydrate: { gramsSum: v.carbs }, totalFat: { gramsSum: v.fat }, nutrients: [["PROTEIN", v.protein], ["DIETARY_FIBER", v.fiber], ["SUGAR", v.sugar], ["SODIUM", v.sodium / 1000], ["CAFFEINE", v.caffeine / 1000]].map(([nutrient, gramsSum]) => ({ nutrient, quantity: { gramsSum } })) } }),
};
const SHORT = new Set(["total-calories", "active-minutes"]);

/** A fake Google that enforces the real limits on ranges and page sizes. */
export const google = (history) => async (url, request) => {
  if (url.includes("oauth2")) return [200, { access_token: "access-2", refresh_token: "refresh-2", expires_in: 3599 }];
  const type = /dataTypes\/([^/]+)\//.exec(url)[1];
  const days = Object.entries(history[type]?.days ?? {}).sort();
  if (url.includes(":reconcile")) {
    const params = new URL(url).searchParams;
    const [, from, to] = /^[a-z_0-9.]+ >= "([\d-]+)" AND [a-z_0-9.]+ < "([\d-]+)"$/.exec(params.get("filter"));
    const points = days.filter(([day]) => day >= from && day < to).flatMap(([day, v]) => RAW[type](day, v));
    const size = type === "sleep" || type === "exercise" ? 25 : 1440;
    const start = Number(params.get("pageToken") ?? 0);
    return [200, { dataPoints: points.slice(start, start + size), ...(start + size < points.length && { nextPageToken: String(start + size) }) }];
  }
  const { range } = JSON.parse(request.body);
  const day = ({ date }) => new Date(Date.UTC(date.year, date.month - 1, date.day)).toISOString().slice(0, 10);
  const [from, to] = [day(range.start), day(range.end)];
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > (SHORT.has(type) ? 14 : 90)) return [400, { error: { message: "range too long" } }];
  return [200, { rollupDataPoints: days.filter(([d]) => d >= from && d < to).map(([d, v]) => ({ civilStartTime: { date: civil(d), time: {} }, ...RAW[type](v) })) }];
};
