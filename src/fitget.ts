// fitget: widgets built from your Google Health data. npm run build turns this file into fitget.js for Scriptable.
// On your Mac, run npm start in the repository: it installs the script, signs in and sends designs through iCloud.
//
// How it fits together:
//   TYPES    what to ask Google for, and how to read each day out of the answer
//   METRICS  one number per day, taken from a type or worked out from several
//   BLOCKS   small pieces that draw metrics at one or more grid sizes
//   a design { name, size, theme, items: [{ block, x, y, w, h, options }] } on a grid of cells

// ---------- Google Health ----------

const LOGIN = "fitget.login";
const HEALTH = "https://health.googleapis.com/v4/users/me/dataTypes";
const MINUTE = 60_000;
const DAY = 86_400_000;

class SignedOut extends Error {}

/** A local day such as "2026-12-21". Days sort and compare as text. */
type Day = string;
interface CivilDate { year: number; month: number; day: number }

interface Login { clientId: string; clientSecret: string; refreshToken: string; accessToken: string; expiresAt: number }
interface Token { access_token: string; refresh_token?: string; expires_in: number }
interface GoogleError { error?: string | { message?: string }; error_description?: string }

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: CivilDate) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
const civil = (day: Day): CivilDate => { const [year, month, date] = day.split("-").map(Number); return { year, month, day: date }; };
/** Days are "2026-12-21" strings, so they sort and compare as text. */
const addDays = (day: Day, n: number): Day => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const localDay = (date: Date): Day => iso({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });

const load = <T>(key: string): T | null => (Keychain.contains(key) ? JSON.parse(Keychain.get(key)) : null);
const save = (key: string, value: unknown) => Keychain.set(key, JSON.stringify(value));

async function send<T>(url: string, { method = "GET", headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<T> {
  const request = new Request(url);
  request.method = method;
  request.headers = headers;
  request.timeoutInterval = 15;
  if (body) request.body = body;
  const json = await request.loadJSON();
  const status = request.response.statusCode;
  if (status === 200) return json as T;
  const failure = json as GoogleError;
  if (status === 401 || failure.error === "invalid_grant") throw new SignedOut("Your Google sign-in has expired.");
  throw new Error(`Google error ${status}: ${failure.error_description ?? (typeof failure.error === "object" ? failure.error.message : failure.error) ?? "no details"}`);
}

function requestToken(login: Pick<Login, "clientId" | "clientSecret">, fields: Record<string, string>) {
  const form = { client_id: login.clientId, client_secret: login.clientSecret, ...fields };
  return send<Token>("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: Object.entries(form).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&"),
  });
}

function saveLogin(login: Pick<Login, "clientId" | "clientSecret"> & Partial<Login>, token: Token): Login {
  const saved: Login = {
    ...login,
    refreshToken: token.refresh_token ?? login.refreshToken ?? "",
    accessToken: token.access_token,
    expiresAt: Date.now() + token.expires_in * 1000,
  };
  save(LOGIN, saved);
  return saved;
}

/** Finishes the sign-in that setup.mjs started, using the values in its QR code. */
async function signIn({ code, verifier, redirect, id, secret }: Record<string, string>) {
  const login = { clientId: id ?? "", clientSecret: secret ?? "" };
  const token = await requestToken(login, {
    grant_type: "authorization_code", code: code ?? "", code_verifier: verifier ?? "", redirect_uri: redirect ?? "",
  });
  saveLogin(login, token);
}

async function accessToken(): Promise<string> {
  const login = load<Login>(LOGIN);
  if (!login) throw new SignedOut("Not signed in.");
  if (login.expiresAt > Date.now() + 60_000) return login.accessToken;
  const token = await requestToken(login, { grant_type: "refresh_token", refresh_token: login.refreshToken });
  return saveLogin(login, token).accessToken;
}


// ---------- Data types ----------
// points: one record per reading. totals: one record per day, added up by Google.
// `span` is the longest range Google accepts in one request.

/** One night: minutes in each stage, and bedtime and wake-up as minutes from the wake-up day's midnight. */
interface Night { asleep: number; deep: number; rem: number; light: number; awake: number; start: number; end: number; longest: number }
interface Food { kcal: number; carbs: number; fat: number; protein: number; fiber: number; sugar: number; sodium: number; caffeine: number }
interface Workout { name: string; minutes: number }

/** What fitget keeps for one day of each type. */
interface Values {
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
type TypeId = keyof Values;

// The shapes Google sends (Google Health API v4), only as far as fitget reads them.
interface Interval { startTime: string; endTime: string; startUtcOffset?: string; endUtcOffset?: string }
interface SleepPoint { sleep: { interval: Interval; summary?: { minutesAsleep?: string; stagesSummary?: { type: string; minutes?: string }[] } } }
interface ExercisePoint { exercise: { interval: Interval; displayName?: string; exerciseType?: string; activeDuration?: string } }
type DailyPoint = Record<string, ({ date: CivilDate } & Record<string, unknown>) | undefined>;
type RollupPoint = { civilStartTime: { date: CivilDate } } & Record<string, Record<string, unknown> | undefined>;
interface FoodLog {
  energy?: { kcalSum?: number }; totalCarbohydrate?: { gramsSum?: number }; totalFat?: { gramsSum?: number };
  nutrients?: { nutrient: string; quantity: { gramsSum?: number } }[];
}

interface PointsType<K extends TypeId> { kind: "points"; field: string; span: number; read: (point: never) => Partial<Record<Day, Values[K] | null>>; join?: (a: Values[K], b: Values[K]) => Values[K] }
interface TotalsType<K extends TypeId> { kind: "totals"; span: number; read: (point: RollupPoint) => Values[K] | null; join?: undefined }
type DataType<K extends TypeId> = PointsType<K> | TotalsType<K>;

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const seconds = (duration: string | undefined) => parseFloat(duration ?? "0");
const num = (value: unknown) => (typeof value === "number" ? value : null);

function daily(field: string, key: string, read: (value: Record<string, unknown>) => number | null) {
  return {
    kind: "points" as const, field: `${field}.date`, span: 400,
    read: (point: DailyPoint): Partial<Record<Day, number | null>> => { const value = point[key]; return value ? { [iso(value.date)]: read(value) } : {}; },
  };
}
function totals<T>(key: string, read: (value: Record<string, unknown>) => T | null, span = 90) {
  return { kind: "totals" as const, span, read: (point: RollupPoint) => { const value = point[key]; return value ? read(value) : null; } };
}
const count = (value: unknown) => Number(value ?? 0);

/** A local day and the minutes since its midnight. Google omits its documented civil times, so apply the UTC offset. */
function localTime(time: string, offset: string | undefined) {
  const at = Date.parse(time) + seconds(offset) * 1000;
  return { day: new Date(at).toISOString().slice(0, 10), at };
}

function readNight({ sleep }: SleepPoint): Partial<Record<Day, Night>> {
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
function joinNights(a: Night, b: Night): Night {
  const main = a.longest >= b.longest ? a : b;
  return {
    start: main.start, end: main.end, longest: main.longest,
    asleep: a.asleep + b.asleep, deep: a.deep + b.deep, rem: a.rem + b.rem, light: a.light + b.light, awake: a.awake + b.awake,
  };
}

function readFood(log: FoodLog): Food | null {
  if (log.energy?.kcalSum === undefined) return null;
  const grams = (name: string) => log.nutrients?.find((n) => n.nutrient === name)?.quantity.gramsSum ?? 0;
  return {
    kcal: log.energy.kcalSum, carbs: log.totalCarbohydrate?.gramsSum ?? 0, fat: log.totalFat?.gramsSum ?? 0,
    protein: grams("PROTEIN"), fiber: grams("DIETARY_FIBER"), sugar: grams("SUGAR"), sodium: grams("SODIUM") * 1000, caffeine: grams("CAFFEINE") * 1000,
  };
}

function readWorkout({ exercise: e }: ExercisePoint): Partial<Record<Day, Workout[]>> {
  return {
    [localTime(e.interval.startTime, e.interval.startUtcOffset).day]: [{
      name: e.displayName || (e.exerciseType ?? "Workout").toLowerCase().replaceAll("_", " "),
      minutes: Math.round((e.activeDuration ? seconds(e.activeDuration) * 1000 : Date.parse(e.interval.endTime) - Date.parse(e.interval.startTime)) / MINUTE),
    }],
  };
}

const TYPES: { [K in TypeId]: DataType<K> } = {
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
  "nutrition-log": totals("nutritionLog", (v) => readFood(v as FoodLog)),
  "hydration-log": totals("hydrationLog", (v) => num((v.amountConsumed as { millilitersSum?: number } | undefined)?.millilitersSum)),
  weight: totals("weight", (v) => { const grams = num(v.weightGramsAvg); return grams ? grams / 1000 : null; }),
  "body-fat": totals("bodyFat", (v) => num(v.bodyFatPercentageAvg)),
};

/** Every day of one type from `start` up to, not including, `end`. */
async function fetchDays<K extends TypeId>(type: K, start: Day, end: Day, headers: Record<string, string>): Promise<Record<Day, Values[K]>> {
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
    const to = [addDays(from, spec.span), end].sort()[0]!;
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

// ---------- History on the phone ----------
// Each type has its own file, so widgets that refresh together never overwrite each other's data.
// A file is { since, fetchedAt, days: { "2026-12-21": value } }.

interface History<K extends TypeId = TypeId> { since: Day; fetchedAt: number; days: Partial<Record<Day, Values[K]>> }
type Histories = { [K in TypeId]?: History<K> };

const YEAR = 365;
const files = {
  path(name: string) {
    const manager = FileManager.local();
    const folder = manager.joinPath(manager.documentsDirectory(), "fitget");
    if (!manager.fileExists(folder)) manager.createDirectory(folder, true);
    return manager.joinPath(folder, `${name}.json`);
  },
  read<T>(name: string): T | null {
    const path = this.path(name);
    return FileManager.local().fileExists(path) ? (JSON.parse(FileManager.local().readString(path)) as T) : null;
  },
  write(name: string, value: unknown) { FileManager.local().writeString(this.path(name), JSON.stringify(value)); },
};

/**
 * Scriptable's iCloud folder, where the Mac (setup.mjs) leaves fitget/designs.json and, once, fitget/login.json.
 * Null when Scriptable has no iCloud.
 */
const cloud = {
  path(name: string) {
    let manager: FileManager;
    try { manager = FileManager.iCloud(); } catch { return null; }
    return manager.joinPath(manager.joinPath(manager.documentsDirectory(), "fitget"), `${name}.json`);
  },
  async read<T>(name: string): Promise<T | null> {
    const path = this.path(name);
    if (!path || !FileManager.iCloud().fileExists(path)) return null;
    await FileManager.iCloud().downloadFileFromiCloud(path);
    return JSON.parse(FileManager.iCloud().readString(path)) as T;
  },
  remove(name: string) { const path = this.path(name); if (path) FileManager.iCloud().remove(path); },
};

/** Moves a login the Mac signed in with into this phone's Keychain, and off iCloud. */
async function adoptLogin() {
  const login = await cloud.read<Login>("login").catch(() => null);
  if (!login) return;
  save(LOGIN, login);
  cloud.remove("login");
}

/** Brings one type up to date. After the first long fetch, only the days since the last one are asked for again. */
async function syncType<K extends TypeId>(type: K, { maxAge, back }: { maxAge: number; back: number }, headers: () => Promise<Record<string, string>>): Promise<History<K>> {
  const saved = files.read<History<K>>(type);
  const today = localDay(new Date());
  const wanted = addDays(today, -back);
  const enough = saved !== null && saved.since <= wanted;
  if (enough && Date.now() - saved.fetchedAt < maxAge) return saved;
  // Go a week further back than the last fetch, because Google adds and corrects recent days late.
  const start = enough ? [saved.since, addDays(localDay(new Date(saved.fetchedAt)), -7)].sort()[1]! : wanted;
  const fresh = await fetchDays(type, start, addDays(today, 1), await headers());
  const kept = Object.entries(saved?.days ?? {}).filter(([day]) => day < start);
  const history: History<K> = { since: enough ? saved.since : wanted, fetchedAt: Date.now(), days: { ...Object.fromEntries(kept), ...fresh } };
  files.write(type, history);
  return history;
}

/** Loads the types a design needs. A type that fails falls back to its saved history. */
async function loadHistory(types: TypeId[], { maxAge, inWidget }: { maxAge: number; inWidget: boolean }) {
  let token: Promise<string> | undefined;
  const headers = async () => ({ Authorization: `Bearer ${await (token ??= accessToken())}`, "Content-Type": "application/json" });
  const history: Histories = {};
  const problems: string[] = [];
  const queue = [...types];
  const store = <K extends TypeId>(type: K, value: History<K>) => { (history as Record<K, History<K>>)[type] = value; };
  // Three at a time keeps a first fetch of a whole year under Google's request limit.
  await Promise.all([1, 2, 3].map(async () => {
    for (let type = queue.shift(); type !== undefined; type = queue.shift()) {
      const saved = files.read<History>(type);
      // A widget has little time to run, so the full year is only fetched inside the app.
      const back = inWidget ? (saved ? Math.round((Date.parse(localDay(new Date())) - Date.parse(saved.since)) / DAY) : 28) : YEAR;
      try {
        store(type, await syncType(type, { maxAge, back }, headers));
      } catch (error) {
        if (error instanceof SignedOut) throw error;
        problems.push(`${type}: ${error instanceof Error ? error.message : String(error)}`);
        if (saved) store(type, saved);
      }
    }
  }));
  if (types.length && !Object.keys(history).length) throw new Error(problems[0]);
  return { history, problems };
}

// ---------- Metrics ----------
// at(d, day) returns a number or null. `total` metrics keep growing until the day ends.
// better: 1 when more is good, -1 when less is good, 0 when neither.

type Unit = "duration" | "clock" | "%" | "ms" | "bpm" | "/min" | "°C" | "" | "km" | "min" | "kcal" | "g" | "mg" | "ml" | "kg" | "×";
type HueName = keyof typeof HUES;
interface Metric {
  name: string; short?: string; icon: string; hue: HueName; unit: Unit; better: 1 | 0 | -1;
  goal?: number; decimals?: number; signed?: boolean; total?: boolean; derived?: string;
  needs: TypeId[];
  at: (d: HealthData, day: Day) => number | null;
}

const average = (list: number[]) => (list.length ? sum(list) / list.length : null);
/** The standard deviation, or 0 for an empty list. */
const spread = (list: number[]) => (list.length ? Math.sqrt(average(list.map((v) => (v - average(list)!) ** 2))!) : 0);
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
function from<K extends TypeId>(type: K, get?: (value: Values[K]) => number): Pick<Metric, "needs" | "at"> {
  return { needs: [type], at: (d, day) => { const v = d.raw(type, day); return v === null ? null : get ? get(v) : (v as number); } };
}

/** How far a day is from the four weeks before it, in standard deviations. */
function unusual(d: HealthData, id: string, day: Day) {
  const value = d.on(id, day);
  const earlier = d.before(id, day, 28);
  if (value === null || earlier.length < 7) return null;
  return (value - average(earlier)!) / Math.max(spread(earlier), Math.abs(average(earlier)!) * 0.01, 0.05);
}

const SLEEP_GOAL = 480;
const METRICS: Record<string, Metric> = {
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
      return month.length < 14 || !average(month) ? null : (average(d.before("zone", day, 7)) ?? 0) / average(month)!;
    },
  },
};

/** Everything blocks read: values by metric and day, with gaps as null. */
class HealthData {
  readonly history: Histories;
  readonly today: Day;
  readonly fetchedAt: number;
  private readonly cache: Record<string, Record<Day, number | null>> = {};
  constructor(history: Histories, today: Day = localDay(new Date())) {
    this.history = history;
    this.today = today;
    const times = Object.values(history).map((h) => h.fetchedAt);
    this.fetchedAt = times.length ? Math.min(...times) : Date.now();
  }
  covers(type: TypeId, day: Day) { return this.history[type] !== undefined && day >= this.history[type].since; }
  raw<K extends TypeId>(type: K, day: Day): Values[K] | null { return (this.history[type] as History<K> | undefined)?.days[day] ?? null; }
  on(id: string, day: Day): number | null {
    const cache = (this.cache[id] ??= {});
    const known = cache[day];
    return known !== undefined ? known : (cache[day] = METRICS[id]!.at(this, day));
  }
  now(id: string) { return this.on(id, this.today); }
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
  mean(id: string, n: number, skip = 0) { return average(this.before(id, addDays(this.today, METRICS[id]!.total ? -skip : 1 - skip), n)); }
  usual(id: string) { const values = this.before(id, this.today, 28); return values.length < 3 ? null : average(values); }
}

// ---------- Formatting ----------

/** A real minus sign, and none at all on a value that rounds to zero. */
const minus = (string: string) => (/[1-9]/.test(string) ? string.replace("-", "−") : string.replace("-", ""));
const plain = (n: number, decimals = 0) => minus(n.toLocaleString([], { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
const duration = (minutes: number) => { const m = Math.round(minutes); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };
const clockTime = (minutes: number) => new Date(2000, 0, 1, 0, Math.round(minutes)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const shortName = (id: string) => METRICS[id]!.short ?? METRICS[id]!.name;

function format(id: string, value: number | null) {
  const { unit, decimals = 0, signed } = METRICS[id]!;
  if (value === null) return "–";
  if (unit === "duration") return duration(value);
  if (unit === "clock") return clockTime(value);
  const number = `${signed && value > 0 ? "+" : ""}${plain(value, decimals)}`;
  return unit === "%" || unit === "×" || unit === "/min" ? `${number}${unit}` : unit ? `${number} ${unit}` : number;
}

/** A difference, such as "+12m" or "−3 ms". Clock times differ by minutes. */
function difference(id: string, change: number) {
  const { unit } = METRICS[id]!;
  const size = unit === "duration" || unit === "clock" ? duration(Math.abs(change)) : format(id, Math.abs(change)).replace("+", "");
  return `${!/[1-9]/.test(size) ? "±" : change < 0 ? "−" : "+"}${size}`;
}

const dayName = (day: Day, weekday: "short" | "narrow" | "long" = "short") => new Date(`${day}T12:00`).toLocaleDateString([], { weekday });
const monthName = (day: Day) => new Date(`${day}T12:00`).toLocaleDateString([], { month: "short" });

function updatedAt(d: HealthData) {
  const at = new Date(d.fetchedAt);
  return localDay(at) === d.today
    ? at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : at.toLocaleDateString([], { day: "numeric", month: "short" });
}

// ---------- Look ----------

const HUES: Record<"violet" | "aqua" | "orange" | "blue" | "magenta" | "yellow" | "green" | "red", [string, string]> = {
  violet: ["#6a4ce2", "#9887ef"], aqua: ["#00b894", "#00a888"], orange: ["#f47230", "#e76624"], blue: ["#257de0", "#338ced"],
  magenta: ["#ee7fac", "#e24d8b"], yellow: ["#f2a600", "#d28e05"], green: ["#008a17", "#0aac23"], red: ["#ec4647", "#eb6263"],
};
// `mode` fixes light or dark text on backgrounds that don't follow the phone's appearance.
type Mode = "auto" | "light" | "dark";
interface Theme { name: string; mode: Mode; colors?: [string, string]; transparent?: boolean }
const THEMES: Record<string, Theme> = {
  auto: { name: "Automatic", mode: "auto" },
  black: { name: "Black", mode: "dark", colors: ["#000000", "#000000"] },
  night: { name: "Night", mode: "dark", colors: ["#1c2350", "#0b0d1f"] },
  forest: { name: "Forest", mode: "dark", colors: ["#14463c", "#081d1a"] },
  plum: { name: "Plum", mode: "dark", colors: ["#4a1942", "#1b0a1e"] },
  sand: { name: "Sand", mode: "light", colors: ["#fbf3e4", "#f1dfc4"] },
  sky: { name: "Sky", mode: "light", colors: ["#e4f1ff", "#c3dcf7"] },
  glass: { name: "Glass", mode: "dark", transparent: true },
};

let mode: Mode = "auto";
function tone(light: string, dark: string, alpha = 1) {
  if (mode === "auto") return Color.dynamic(new Color(light, alpha), new Color(dark, alpha));
  return new Color(mode === "light" ? light : dark, alpha);
}
const ink = () => tone("#191919", "#efefef");
const muted = () => tone("#5f5f5f", mode === "dark" ? "#c4c4c8" : "#9c9c9c");
const faint = () => tone("#191919", "#ffffff", mode === "dark" ? 0.12 : 0.07);
const hue = (name: HueName, alpha = 1) => tone(...HUES[name], alpha);

function column(parent: WidgetContainer) {
  const stack = parent.addStack();
  stack.layoutVertically();
  return stack;
}

function row(parent: WidgetContainer, spacing = 0) {
  const stack = parent.addStack();
  stack.centerAlignContent();
  stack.spacing = spacing;
  return stack;
}

function text(parent: WidgetContainer, string: string, font: Font, color = ink()) {
  const label = parent.addText(string);
  label.font = font;
  label.textColor = color;
  label.lineLimit = 1;
  label.minimumScaleFactor = 0.6;
  return label;
}
const small = (parent: WidgetContainer, string: string, color = muted(), size = 11) => text(parent, string, Font.mediumSystemFont(size), color);

function paragraph(parent: WidgetContainer, string: string, size = 12, color = ink(), lines = 0) {
  const label = text(parent, string, Font.mediumSystemFont(size), color);
  label.lineLimit = lines;
  return label;
}

function icon(parent: WidgetContainer, name: string, size: number, color: Color) {
  const symbol = SFSymbol.named(name);
  symbol.applyFont(Font.semiboldSystemFont(size));
  const image = parent.addImage(symbol.image);
  image.imageSize = new Size(size + 3, size + 3);
  image.tintColor = color;
}

/** The icon and name at the top of a block, with an optional note on the right. */
function heading(b: Pick<Box, "box" | "color">, name: string, symbol: string, note?: string | null) {
  const line = row(b.box, 4);
  icon(line, symbol, 10, b.color());
  small(line, name);
  line.addSpacer();
  if (note) small(line, note, muted(), 10);
  return line;
}

/** "7h 22m" with large digits and smaller units on a shared baseline. */
function figure(parent: WidgetContainer, value: string, size: number, color = ink()) {
  const line = parent.addStack();
  line.bottomAlignContent();
  line.size = new Size(0, Math.ceil(size * 1.2)); // SwiftUI shrinks text that shares its height with open spacers
  const unitSize = Math.max(9, Math.round(size * 0.56));
  (value.match(/[+−]?[\d.,:\s  ]*\d|[^\d\s+−]+/g) ?? []).forEach((part, i) => {
    const isUnit = !/\d/.test(part) && part !== "–";
    if (i) line.addSpacer(isUnit ? 1.5 : size * 0.16);
    const box = line.addStack();
    // Bottom alignment ignores baselines, so lift the units by the difference.
    if (isUnit) box.setPadding(0, 0, (size - unitSize) * 0.22, 0);
    text(box, part.trim(), Font.semiboldRoundedSystemFont(isUnit ? unitSize : size), isUnit ? muted() : color);
  });
}

/** A filled pill made from an empty stack. */
function bar(parent: WidgetContainer, width: number, height: number, color: Color, radius = Math.min(width, height) / 2) {
  const shape = parent.addStack();
  shape.size = new Size(Math.max(width, 1), height);
  shape.backgroundColor = color;
  shape.cornerRadius = radius;
}

/**
 * A drawing in one hue on a clear ground. iOS keeps its transparency on Tinted and Clear Home Screens,
 * and the tint follows light and dark mode, which pixels alone can't.
 */
interface Pen {
  line(points: [number, number][], thickness: number, alpha?: number): void;
  block(x: number, y: number, w: number, h: number, radius: number, alpha?: number): void;
  dot(x: number, y: number, r: number, alpha?: number): void;
}
function drawing(parent: WidgetContainer, width: number, height: number, hueName: HueName, draw: (pen: Pen) => void) {
  const context = new DrawContext();
  context.size = new Size(width, height);
  context.opaque = false;
  context.respectScreenScale = true;
  draw({
    line(points, thickness, alpha = 1) {
      const path = new Path();
      points.forEach(([x, y], i) => (i ? path.addLine(new Point(x, y)) : path.move(new Point(x, y))));
      context.addPath(path);
      context.setStrokeColor(hue(hueName, alpha));
      context.setLineWidth(thickness);
      context.strokePath();
    },
    block(x, y, w, h, radius, alpha = 1) {
      const path = new Path();
      const r = Math.min(radius, w / 2, h / 2);
      path.addRoundedRect(new Rect(x, y, w, h), r, r);
      context.addPath(path);
      context.setFillColor(hue(hueName, alpha));
      context.fillPath();
    },
    dot(x, y, r, alpha = 1) {
      context.setFillColor(hue(hueName, alpha));
      context.fillEllipse(new Rect(x - r, y - r, 2 * r, 2 * r));
    },
  });
  const image = parent.addImage(context.getImage());
  image.imageSize = new Size(width, height);
  image.tintColor = hue(hueName);
}

function ring(parent: WidgetContainer, share: number, diameter: number, thickness: number, color: Color, track = faint()) {
  const stack = parent.addProgress(clamp(share * 100, 0, 100), { style: "circular", progressColor: color, trackColor: track, thickness });
  stack.size = new Size(diameter, diameter);
  stack.centerAlignContent();
  return stack;
}

// ---------- Charts ----------

/** Splits a range into bars or points: days up to a month, then weeks, then months for a year of bars. */
interface Bucket { day: Day; value: number | null; current: boolean; label: string }
function buckets(d: HealthData, id: string, range: number, { months = false } = {}): Bucket[] {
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
    const finished = group.filter((day) => !(METRICS[id]!.total && day === d.today));
    const values = finished.map((day) => d.on(id, day)).filter((v) => v !== null);
    const last = group[group.length - 1]!;
    return { day: last, value: average(values), current: i === groups.length - 1, label: months ? monthName(last)[0]! : "" };
  });
}

function barChart(parent: WidgetContainer, list: Bucket[], hueName: HueName, width: number, height: number, { labels = false, goal }: { labels?: boolean; goal?: number } = {}) {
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
function lineChart(parent: WidgetContainer, list: Bucket[], hueName: HueName, width: number, height: number, { band }: { band?: [number, number] | null } = {}) {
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
    const [lastX, lastY] = points[points.length - 1]!;
    pen.dot(lastX, lastY, 4);
  });
}

/** Average plus or minus one standard deviation over the last 60 days. */
function usualBand(d: HealthData, id: string): [number, number] | null {
  const values = d.before(id, d.today, 60);
  return values.length < 10 ? null : [average(values)! - spread(values), average(values)! + spread(values)];
}

const STAGES: [keyof Night, string, number][] = [["deep", "Deep", 1], ["rem", "REM", 0.6], ["light", "Light", 0.3]];

/** One whole split into parts, stepped in opacity so the parts survive tinted Home Screens. */
interface Part { value: number; color: Color; name: string; label: string }
function splitBar(parent: WidgetContainer, parts: Pick<Part, "value" | "color">[], width: number, height = 8) {
  const shown = parts.filter((p) => p.value > 0);
  if (!shown.length) return bar(parent, width, height, faint());
  const room = width - 2 * (shown.length - 1);
  const total = sum(shown.map((p) => p.value));
  const line = row(parent, 2);
  for (const { value, color } of shown) bar(line, Math.max(4, (value / total) * room), height, color);
}

function legend(parent: WidgetContainer, parts: Pick<Part, "name" | "label" | "color">[]) {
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
function refreshControl(parent: WidgetContainer, d: HealthData) {
  const control = row(parent, 3);
  small(control, updatedAt(d), muted(), 10);
  icon(control, "arrow.clockwise", 8, muted());
  control.setAction("Refresh", { id: "refresh" });
}

// ---------- Blocks ----------
// draw(b) gets { box, w, h, cols, rows, d, o, color(alpha), hue }. w and h are the points inside the block's padding.
// sizes are [columns, rows] in grid cells. options name the choices the designer offers.

/** The settings a block reads. Each block only reads the ones its `options` declare, which always have a value. */
interface Options { metric: string; second: string; third: string; other: string; range: number; goal: number; set: string; when: string; color?: HueName }
type Option =
  | { kind: "metric"; value: string; list: string[] }
  | { kind: "range"; value: number; list: number[] }
  | { kind: "choice"; value: string; list: string[] }
  | { kind: "goal"; value?: undefined; list?: undefined }
  | { kind: "number"; value: number | undefined; unit: string; list?: undefined };
/** What a block draws into: w and h are the points inside its padding, cols and rows its grid cells. */
interface Box { box: WidgetStack; w: number; h: number; cols: number; rows: number; d: HealthData; o: Options; hue: HueName; color: (alpha?: number) => Color }
interface Block {
  name: string; group: string; about: string;
  sizes: [number, number][];
  options?: Record<string, Option>;
  plain?: boolean;
  needs?: (o: Options) => string[];
  draw: (b: Box) => void;
}

const ALL = Object.keys(METRICS);
const WITH_GOAL = ALL.filter((id) => METRICS[id]!.goal);
const COUNTABLE = ALL.filter((id) => METRICS[id]!.unit !== "clock" && !METRICS[id]!.signed);
const RANGES = [7, 14, 30, 90, 365];
const rangeName = (range: number) => ({ 7: "7 days", 14: "14 days", 30: "30 days", 90: "3 months", 365: "1 year" } as Record<number, string>)[range] ?? `${range} days`;

const metricOption = (value: string, list = ALL): Option => ({ kind: "metric", value, list });
const rangeOption = (value: number, list = RANGES): Option => ({ kind: "range", value, list });
const goalOption: Option = { kind: "goal" };

const goalOf = (o: Options) => o.goal ?? METRICS[o.metric]!.goal ?? 1;
const met = (id: string, value: number | null, goal: number) => value !== null && (METRICS[id]!.better < 0 ? value <= goal : value >= goal);

/** Big number with a note under it, or just the note when there is no value. */
function reading(b: Pick<Box, "box">, id: string, value: number | null, size: number, note?: string) {
  if (value === null) return void small(b.box, "No data yet");
  figure(b.box, format(id, value), size);
  if (note) small(b.box, note, muted(), 10);
}

const BLOCKS: Record<string, Block> = {
  // ----- Any metric -----
  number: {
    name: "Number", group: "Any metric", about: "Today's value, with your usual next to it", sizes: [[1, 1], [2, 1]],
    options: { metric: metricOption("hrv") },
    draw(b) {
      const { metric } = b.o;
      const value = b.d.now(metric);
      if (b.cols === 1) {
        icon(b.box, METRICS[metric].icon, 12, b.color());
        b.box.addSpacer();
        figure(b.box, format(metric, value), 16);
        return void small(b.box, shortName(metric), muted(), 9);
      }
      const usual = b.d.usual(metric);
      heading(b, shortName(metric), METRICS[metric].icon, usual === null ? null : `Usual ${format(metric, usual)}`);
      b.box.addSpacer();
      reading(b, metric, value, 20);
    },
  },
  trend: {
    name: "Trend line", group: "Any metric", about: "The shape over time, with your usual range shaded", sizes: [[2, 1], [2, 2], [4, 1], [4, 2]],
    options: { metric: metricOption("hrv"), range: rangeOption(30) },
    draw(b) {
      const { metric, range } = b.o;
      const list = buckets(b.d, metric, range);
      const band = range <= 31 ? usualBand(b.d, metric) : null;
      const value = b.d.now(metric);
      if (b.rows === 1) {
        const line = row(b.box);
        const side = column(line);
        side.size = new Size(b.w * (b.cols === 4 ? 0.3 : 0.48), b.h);
        heading({ ...b, box: side }, shortName(metric), METRICS[metric].icon);
        side.addSpacer();
        reading({ ...b, box: side }, metric, value, 18);
        line.addSpacer();
        return void lineChart(line, list, b.hue, b.w * (b.cols === 4 ? 0.66 : 0.46), b.h - 4, { band });
      }
      heading(b, shortName(metric), METRICS[metric].icon, rangeName(range));
      b.box.addSpacer(2);
      reading(b, metric, value, 22);
      b.box.addSpacer();
      lineChart(b.box, list, b.hue, b.w, b.h - 54, { band });
    },
  },
  bars: {
    name: "Bars", group: "Any metric", about: "Days, weeks or months side by side", sizes: [[2, 1], [2, 2], [4, 1], [4, 2]],
    options: { metric: metricOption("steps", COUNTABLE), range: rangeOption(7) },
    draw(b) {
      const { metric, range } = b.o;
      const list = buckets(b.d, metric, range, { months: range === 365 });
      const mean = b.d.mean(metric, range);
      if (b.rows === 1) {
        const line = row(b.box);
        const side = column(line);
        side.size = new Size(b.w * (b.cols === 4 ? 0.3 : 0.48), b.h);
        heading({ ...b, box: side }, shortName(metric), METRICS[metric].icon);
        side.addSpacer();
        reading({ ...b, box: side }, metric, b.d.now(metric), 18);
        line.addSpacer();
        return void barChart(line, list, b.hue, b.w * (b.cols === 4 ? 0.66 : 0.46), b.h - 4);
      }
      heading(b, shortName(metric), METRICS[metric].icon, mean === null ? null : `Avg ${format(metric, mean)}`);
      b.box.addSpacer(2);
      reading(b, metric, b.d.now(metric), 22);
      b.box.addSpacer();
      barChart(b.box, list, b.hue, b.w, b.h - 54, { labels: range === 7 || range === 365 || (range === 14 && b.cols === 4) });
    },
  },
  goal: {
    name: "Goal ring", group: "Any metric", about: "How close today is to your goal", sizes: [[1, 1], [2, 1], [2, 2]],
    options: { metric: metricOption("steps", WITH_GOAL), goal: goalOption },
    draw(b) {
      const { metric } = b.o;
      const goal = goalOf(b.o);
      const value = b.d.now(metric);
      const share = value === null ? 0 : value / goal;
      if (b.cols === 1 || b.rows === 2) {
        const side = b.cols === 1 ? Math.min(b.w, b.h) : Math.min(b.w, b.h - 34);
        if (b.rows === 2) { heading(b, shortName(metric), METRICS[metric].icon); b.box.addSpacer(); }
        const line = row(b.box);
        line.size = new Size(b.w, side);
        line.addSpacer();
        const inside = ring(line, share, side - 4, b.cols === 1 ? 5 : 9, b.color());
        if (b.cols === 1) icon(inside, METRICS[metric].icon, 14, b.color());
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
      icon(inside, METRICS[metric].icon, 12, b.color());
      const side = column(line);
      small(side, shortName(metric));
      figure(side, format(metric, value), 18);
      small(side, `of ${format(metric, goal)}`, muted(), 10);
    },
  },
  calendar: {
    name: "Calendar", group: "Any metric", about: "Months at a glance. Stronger color is a higher value", sizes: [[2, 2], [4, 1], [4, 2]],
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
      heading(b, shortName(metric), METRICS[metric].icon, `${weeks} weeks`);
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
    name: "Then and now", group: "Any metric", about: "This period against the one before it", sizes: [[2, 1], [2, 2]],
    options: { metric: metricOption("steps", COUNTABLE), range: rangeOption(7, [7, 30, 90]) },
    draw(b) {
      const { metric, range } = b.o;
      const now = b.d.mean(metric, range);
      const before = b.d.mean(metric, range, range);
      if (now === null || before === null) { heading(b, shortName(metric), METRICS[metric].icon); b.box.addSpacer(); return void small(b.box, "Not enough days yet"); }
      heading(b, shortName(metric), METRICS[metric].icon, b.rows === 2 ? "Daily average" : `${rangeName(range)}`);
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
    name: "Range", group: "Any metric", about: "Your lowest, average and highest day", sizes: [[2, 1], [2, 2], [4, 1]],
    options: { metric: metricOption("restingHr"), range: rangeOption(90) },
    draw(b) {
      const { metric, range } = b.o;
      const values = b.d.before(metric, b.d.today, range);
      heading(b, shortName(metric), METRICS[metric].icon, rangeName(range));
      b.box.addSpacer();
      if (!values.length) return void small(b.box, "No data yet");
      const parts: [string, number][] = [["Low", Math.min(...values)], ["Average", average(values)!], ["High", Math.max(...values)]];
      if (b.rows === 1) {
        const line = row(b.box);
        parts.forEach(([label, value], i) => {
          if (i) line.addSpacer();
          const part = column(line);
          text(part, b.cols === 4 ? format(metric, value) : format(metric, value).split(" ")[0], Font.semiboldRoundedSystemFont(b.cols === 4 ? 16 : 13));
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
    name: "Streak", group: "Any metric", about: "Days in a row at your goal", sizes: [[1, 1], [2, 1], [4, 1]],
    options: { metric: metricOption("steps", WITH_GOAL), goal: goalOption },
    draw(b) {
      const { metric } = b.o;
      const goal = goalOf(b.o);
      const hit = (day: Day) => met(metric, b.d.on(metric, day), goal);
      // A day that is still running can add to the streak but not break it.
      let count = hit(b.d.today) ? 1 : 0;
      for (let i = 1; hit(addDays(b.d.today, -i)); i++) count++;
      if (b.cols === 1) {
        icon(b.box, METRICS[metric].icon, 12, b.color());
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
      drawing(line, days.length * 8, 8, b.hue, (pen) => days.forEach((day, i) => pen.dot(i * 8 + 4, 4, 3, hit(day) ? 1 : 0.2)));
    },
  },
  weekdays: {
    name: "Weekday pattern", group: "Any metric", about: "Your average Monday to Sunday", sizes: [[2, 2], [4, 1], [4, 2]],
    options: { metric: metricOption("steps", COUNTABLE), range: rangeOption(90, [30, 90, 365]) },
    draw(b) {
      const { metric, range } = b.o;
      const groups = Array.from({ length: 7 }, (): number[] => []);
      for (let i = 1; i <= range; i++) {
        const day = addDays(b.d.today, -i);
        const value = b.d.on(metric, day);
        if (value !== null) groups[(new Date(`${day}T12:00`).getDay() + 6) % 7]!.push(value);
      }
      const means = groups.map(average);
      const best = means.indexOf(Math.max(...means.filter((v) => v !== null)));
      // 1 January 2024 was a Monday.
      const list = means.map((value, i): Bucket => ({ day: `2024-01-0${i + 1}`, value, current: i === best, label: dayName(`2024-01-0${i + 1}`, "narrow") }));
      heading(b, shortName(metric), METRICS[metric].icon, rangeName(range));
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
    name: "Long view", group: "Dashboards", about: "Several metrics across today, a week, a month and longer", sizes: [[4, 2], [4, 4]],
    options: { set: { kind: "choice", value: "Overview", list: ["Overview", "Sleep", "Body", "Activity", "Food"] } },
    needs: ({ set }) => TABLES[set] ?? [],
    draw(b) {
      const ids = TABLES[b.o.set]!.slice(0, b.rows === 4 ? 9 : 5);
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
        line((head) => { icon(head, METRICS[id]!.icon, 9, hue(METRICS[id]!.hue)); small(head, shortName(id), ink(), 11); },
          [b.d.now(id), ...[7, 30, 365].map((n) => b.d.mean(id, n))].map((v) => (METRICS[id]!.unit === "kcal" || METRICS[id]!.unit === "ml" ? (v === null ? "–" : format(id, v).split(" ")[0]!) : format(id, v))));
      }
    },
  },
  changes: {
    name: "What changed", group: "Dashboards", about: "The biggest shifts this week against your last month", sizes: [[2, 2], [4, 2]],
    needs: () => CHANGE_METRICS,
    draw(b) {
      const found = CHANGE_METRICS.flatMap((id) => {
        const month = b.d.before(id, addDays(b.d.today, -7), 28);
        const week = b.d.mean(id, 7);
        if (month.length < 10 || week === null) return [];
        return [{ id, change: week - average(month)!, size: Math.abs(week - average(month)!) / Math.max(spread(month), 1e-6) }];
      }).sort((x, y) => y.size - x.size);
      heading({ ...b, color: muted }, "What changed", "arrow.up.arrow.down", b.cols === 4 ? "This week against the 4 before" : null);
      if (!found.length) { b.box.addSpacer(); return void small(b.box, "Needs two weeks of data"); }
      for (const { id, change } of found.slice(0, b.cols === 4 ? 4 : 3)) {
        b.box.addSpacer();
        const line = row(b.box, 5);
        icon(line, METRICS[id].icon, 11, hue(METRICS[id].hue));
        small(line, shortName(id), ink(), 12);
        line.addSpacer();
        text(line, difference(id, change), Font.semiboldRoundedSystemFont(14));
      }
    },
  },
  link: {
    name: "Connection", group: "Dashboards", about: "Does one thing go with another? Compares your high and low days", sizes: [[2, 2], [4, 1], [4, 2]],
    options: {
      metric: metricOption("steps"), other: metricOption("sleep"),
      when: { kind: "choice", value: "Next day", list: ["Same day", "Next day"] }, range: rangeOption(90, [30, 90, 365]),
    },
    draw(b) {
      const { metric, other, when, range } = b.o;
      const pairs = [];
      for (let i = range; i > 0; i--) {
        const day = addDays(b.d.today, -i);
        const [x, y] = [b.d.on(metric, day), b.d.on(other, when === "Next day" ? addDays(day, 1) : day)];
        if (x !== null && y !== null) pairs.push([x, y]);
      }
      heading(b, `${shortName(metric)} → ${shortName(other)}`, "link", b.cols === 4 ? rangeName(range) : null);
      b.box.addSpacer();
      if (pairs.length < 14) return void small(b.box, "Needs 14 matching days");
      const middle = pairs.map(([x]) => x).sort((x, y) => x - y)[Math.floor(pairs.length / 2)]!;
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
    name: "Today", group: "Dashboards", about: "Sleep, HRV and food in one small block", sizes: [[2, 2]], plain: true,
    needs: () => ["sleep", "hrv", "eaten"],
    draw(b) {
      const top = heading(b, "Sleep", METRICS.sleep.icon);
      refreshControl(top, b.d);
      b.box.addSpacer(3);
      const sleep = b.d.now("sleep");
      if (sleep === null) small(b.box, "No sleep yet", muted(), 16);
      else figure(b.box, duration(sleep), 32);
      b.box.addSpacer(5);
      splitBar(b.box, STAGES.map(([id, , alpha]) => ({ value: b.d.now(id) ?? 0, color: b.color(alpha) })), b.w);
      b.box.addSpacer();
      for (const [id, empty] of [["hrv", "No HRV yet"], ["eaten", "No food logged"]]) {
        const line = row(b.box, 6);
        icon(line, METRICS[id].icon, 12, hue(METRICS[id].hue));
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
      const top = heading(b, "Sleep", METRICS.sleep.icon);
      refreshControl(top, b.d);
      const sleep = b.d.now("sleep");
      const show = (parent: WidgetContainer, size: number) => (sleep === null ? small(parent, "No sleep yet", muted(), 17) : figure(parent, duration(sleep), size));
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
      const known = nights.filter((n) => n.start !== null);
      heading(b, "Sleep schedule", "bed.double.fill");
      b.box.addSpacer();
      if (!known.length) return void small(b.box, "No sleep yet");
      const first = Math.min(...known.map((n) => n.start!));
      const last = Math.max(...known.map((n) => n.end!));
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
      drawing(line, wide, plot, b.hue, (pen) => nights.forEach(({ start, end, day }, i) => {
        if (start === null) return;
        const x = (m: number) => ((m - first) / (last - first)) * wide;
        const thick = Math.min(10, plot / 7 - 3);
        pen.block(x(start), (i + 0.5) * (plot / 7) - thick / 2, x(end!) - x(start), thick, thick / 2, day === b.d.today ? 1 : 0.4);
      }));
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
      heading(b, "Sleep debt", METRICS.debt.icon, "14 nights");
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
      heading(b, "Bedtime drift", METRICS.regularity.icon, "14 nights");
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
        heading(b, "Recovery", METRICS.recovery.icon);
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
      heading(b, "Recovery", METRICS.recovery.icon);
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
      const list = SIGNALS.map((id) => ({ id, value: b.d.now(id), z: unusual(b.d, id, b.d.today) }));
      const known = list.filter((s) => s.z !== null);
      const outside = known.filter((s) => Math.abs(s.z!) > 1.5);
      const summary = !known.length ? "No data yet" : outside.length ? `${outside.length} outside usual` : "All in your usual range";
      if (b.cols === 2) {
        heading(b, "Body signals", "stethoscope");
        b.box.addSpacer(3);
        paragraph(b.box, summary, 13, ink(), 1);
      } else heading(b, "Body signals", "stethoscope", summary);
      b.box.addSpacer();
      const plot = (parent: WidgetContainer, { z }: { z: number | null }, width: number) => drawing(parent, width, 10, b.hue, (pen) => {
        pen.block(0, 3, width, 4, 2, 0.15);
        pen.block(width * 0.25, 3, width * 0.5, 4, 2, 0.35);
        if (z !== null) pen.dot(clamp(width / 2 + (z / 6) * width, 5, width - 5), 5, 5, 1);
      });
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
      heading(b, "Weight", METRICS.weight.icon, rangeName(b.o.range));
      b.box.addSpacer(2);
      if (known.length < 2) return void small(b.box, "Needs 2 weigh-ins");
      figure(b.box, format("weight", smooth), 22);
      small(b.box, `${difference("weight", (((smooth ?? 0) - known[0]!) / b.o.range) * 7)} a week`, muted(), 10);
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
        const inside = ring(part, value === null ? 0 : value / (METRICS[id]!.goal ?? 1), side, b.rows === 2 ? 9 : 5, hue(METRICS[id].hue));
        icon(inside, METRICS[id].icon, b.rows === 2 ? 22 : 13, hue(METRICS[id].hue));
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
      heading(b, "Training load", METRICS.load.icon);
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
      heading(b, "Workouts", METRICS.workout.icon, b.cols === 4 ? `${duration(week)} in 7 days` : `7 d ${duration(week)}`);
      if (!list.length) { b.box.addSpacer(); return void small(b.box, "None in 60 days"); }
      for (const { name, minutes, day } of list.slice(0, b.rows === 1 ? 1 : 3)) {
        b.box.addSpacer();
        const line = row(b.box);
        const words = column(line);
        small(words, name[0].toUpperCase() + name.slice(1), ink(), 12);
        small(words, day === b.d.today ? "Today" : `${dayName(day)} ${civil(day).day}`, muted(), 9);
        line.addSpacer();
        figure(line, duration(minutes), 14);
      }
    },
  },

  // ----- Food -----
  macros: {
    name: "Macros", group: "Food", about: "Calories and the protein, carb and fat split", sizes: [[2, 1], [2, 2], [4, 1]],
    options: { goal: { kind: "number", value: METRICS.eaten.goal, unit: "kcal" } }, needs: () => ["eaten"],
    draw(b) {
      const food = b.d.raw("nutrition-log", b.d.today);
      heading(b, "Food", METRICS.eaten.icon, food ? `Goal ${plain(b.o.goal)}` : null);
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
      heading(b, "Energy balance", METRICS.balance.icon, b.rows === 2 ? "7 days" : null);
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
      heading(b, "Protein", METRICS.protein.icon, "7-day average");
      b.box.addSpacer();
      if (weight === null || protein === null) return void small(b.box, weight === null ? "Needs your weight" : "No food logged");
      figure(b.box, `${plain(protein / weight, 1)} g/kg`, 20);
    },
  },

  // ----- Extras -----
  updated: {
    name: "Refresh", group: "Extras", about: "When data was last fetched. Tap it to fetch again", sizes: [[1, 1], [2, 1]], plain: true,
    needs: () => [],
    draw(b) {
      b.box.addSpacer();
      refreshControl(b.box, b.d);
      b.box.addSpacer();
    },
  },
};

const TABLES: Record<string, string[]> = {
  Overview: ["sleep", "hrv", "restingHr", "steps", "eaten", "recovery", "zone", "burned", "weight"],
  Sleep: ["sleep", "deep", "rem", "efficiency", "debt", "bedtime", "wake", "awake", "regularity"],
  Body: ["recovery", "hrv", "restingHr", "breathing", "spo2", "skinTemp", "vo2max", "weight", "bodyFat"],
  Activity: ["steps", "zone", "active", "distance", "load", "workout", "burned", "floors", "sitting"],
  Food: ["eaten", "protein", "carbs", "fat", "balance", "fiber", "sugar", "water", "caffeine"],
};
const CHANGE_METRICS = ["sleep", "deep", "hrv", "restingHr", "steps", "zone", "eaten", "protein", "bedtime"];
const SIGNALS = ["hrv", "restingHr", "breathing", "skinTemp", "spo2"];

/** An item's options with defaults filled in. */
function optionsOf({ block, options = {} }: Pick<Item, "block" | "options">): Options {
  const chosen: Record<string, string | number | undefined> = options;
  const values = Object.entries(BLOCKS[block]!.options ?? {}).flatMap(([key, { value }]) => {
    const v = chosen[key] ?? value;
    return v === undefined ? [] : [[key, v]];
  });
  return Object.fromEntries(options.color ? [...values, ["color", options.color]] : values) as Options;
}

function metricsOf(item: Item): string[] {
  const block = BLOCKS[item.block]!;
  const o = optionsOf(item);
  const picked = Object.entries(block.options ?? {}).filter(([, { kind }]) => kind === "metric").map(([key]) => (o as unknown as Record<string, string>)[key]!);
  return [...(block.needs?.(o) ?? []), ...picked];
}
const typesFor = (design: Design): TypeId[] => [...new Set(design.items.flatMap(metricsOf).flatMap((id) => METRICS[id]!.needs))];

const BLOCK_HUES: Record<string, HueName> = { today: "violet", sleep: "violet", schedule: "violet", debt: "magenta", tonight: "violet", regularity: "violet", recovery: "green", signals: "aqua", weight: "aqua", load: "green", workouts: "green", macros: "orange", energy: "orange", proteinWeight: "orange", link: "blue" };
function hueOf(item: Item): HueName {
  const o = optionsOf(item);
  return o.color ?? BLOCK_HUES[item.block] ?? (o.metric ? METRICS[o.metric]!.hue : "violet");
}

// ---------- Designs ----------

type SizeName = "small" | "medium" | "large";
interface Item { block: string; x: number; y: number; w: number; h: number; options?: Partial<Record<string, string | number>> & { color?: HueName } }
interface Design { name: string; size: SizeName; theme: string; items: Item[] }
interface Area { x: number; y: number; w: number; h: number }
interface Cut { area: Area; item?: Item; axis?: "rows" | "columns"; parts?: Cut[] }

const SIZES: Record<SizeName, { cols: number; rows: number }> = { small: { cols: 2, rows: 2 }, medium: { cols: 4, rows: 2 }, large: { cols: 4, rows: 4 } };
const item = (block: string, x: number, y: number, w: number, h: number, options?: Item["options"]): Item => ({ block, x, y, w, h, ...(options && { options }) });
const DEFAULTS: Record<SizeName, Design> = {
  small: { name: "Today", size: "small", theme: "auto", items: [item("today", 0, 0, 2, 2)] },
  medium: { name: "Today", size: "medium", theme: "auto", items: [item("sleep", 0, 0, 2, 2), item("number", 2, 0, 2, 1, { metric: "hrv" }), item("macros", 2, 1, 2, 1)] },
  large: {
    name: "Today", size: "large", theme: "auto",
    items: [item("sleep", 0, 0, 4, 2), item("trend", 0, 2, 2, 1, { metric: "hrv" }), item("macros", 2, 2, 2, 1), item("trend", 0, 3, 2, 1, { metric: "restingHr" }), item("goal", 2, 3, 2, 1, { metric: "steps" })],
  },
};

/** Throws a sentence for the person when a design can't be drawn. */
function checkDesign(input: unknown): Design {
  const design = input as Design;
  const grid = (SIZES as Partial<Record<string, { cols: number; rows: number }>>)[design?.size];
  if (!grid || !Array.isArray(design.items) || typeof design.name !== "string") throw new Error("This isn't a fitget design.");
  const taken = new Set<string>();
  for (const it of design.items) {
    const block = BLOCKS[it.block];
    if (!block || !block.sizes.some(([w, h]) => w === it.w && h === it.h)) throw new Error("This design needs a newer fitget script. Copy the latest one from the designer.");
    for (const [key, option] of Object.entries(block.options ?? {})) {
      const value = it.options?.[key];
      if (value !== undefined && (option.list ? !(option.list as (string | number)[]).includes(value) : !(typeof value === "number" && Number.isFinite(value) && value > 0))) throw new Error("This design has a setting this fitget script doesn't know.");
    }
    if (it.options?.color && !HUES[it.options.color]) throw new Error("This design has a color this fitget script doesn't know.");
    for (let x = it.x; x < it.x + it.w; x++) {
      for (let y = it.y; y < it.y + it.h; y++) {
        if (!(x >= 0 && y >= 0 && x < grid.cols && y < grid.rows) || taken.has(`${x},${y}`)) throw new Error("Blocks in this design overlap or don't fit.");
        taken.add(`${x},${y}`);
      }
    }
  }
  if (!THEMES[design.theme]) design.theme = "auto";
  return design;
}

const GAP = 8;
const PADDING = 14;
/** Widget sizes in points by screen width, from Apple's guidelines. Screens in between round down. */
function widgetSize(size: SizeName): [number, number] {
  const { width, height } = Device.screenSize();
  const screen = Math.min(width, height);
  const [short, wide, tall] = screen >= 428 ? [170, 364, 382] : screen >= 390 ? [158, 338, 354] : screen >= 375 ? [155, 329, 345] : [141, 292, 311];
  return ({ small: [short, short], medium: [wide, short], large: [wide, tall] } as Record<SizeName, [number, number]>)[size];
}

/** Points covered by an area of grid cells, with the gaps inside it. */
function areaSize(size: SizeName, { w, h }: Pick<Area, "w" | "h">) {
  const { cols, rows } = SIZES[size];
  const [width, height] = widgetSize(size);
  const cell = (length: number, count: number) => (length - 2 * PADDING - (count - 1) * GAP) / count;
  return new Size(w * cell(width, cols) + (w - 1) * GAP, h * cell(height, rows) + (h - 1) * GAP);
}

/**
 * Scriptable can only nest rows and columns, so cut the grid along any line that no block crosses,
 * and again inside each part, until every part is one block or empty.
 */
function split(items: Item[], area: Area): Cut {
  const inside = items.filter((i) => i.x < area.x + area.w && i.x + i.w > area.x && i.y < area.y + area.h && i.y + i.h > area.y);
  if (!inside.length) return { area };
  if (inside.length === 1 && inside[0].w === area.w && inside[0].h === area.h) return { area, item: inside[0] };
  for (const [axis, start, size] of [["rows", "y", "h"], ["columns", "x", "w"]] as const) {
    const cuts = [area[start]];
    for (let at = area[start] + 1; at < area[start] + area[size]; at++) if (!inside.some((i) => i[start] < at && i[start] + i[size] > at)) cuts.push(at);
    if (cuts.length === 1) continue;
    cuts.push(area[start] + area[size]);
    return { area, axis, parts: cuts.slice(0, -1).map((from, n) => split(inside, { ...area, [start]: from, [size]: cuts[n + 1] - from })) };
  }
  throw new Error("Blocks in this design interlock. Move one of them.");
}

function drawDesign(design: Design, d: HealthData) {
  const theme = THEMES[design.theme] ?? THEMES.auto!;
  mode = theme.mode;
  const widget = new ListWidget();
  if (theme.transparent) widget.backgroundStyle = "transparent";
  else if (theme.colors) {
    const gradient = new LinearGradient();
    gradient.colors = theme.colors.map((c) => new Color(c));
    gradient.locations = [0, 1];
    widget.backgroundGradient = gradient;
  } else widget.backgroundColor = tone("#ffffff", "#191919");
  widget.setPadding(PADDING, PADDING, PADDING, PADDING);

  const { cols, rows } = SIZES[design.size];

  const place = (parent: WidgetContainer, node: Cut) => {
    const box = parent.addStack();
    box.size = areaSize(design.size, node.area);
    if (node.item) return void drawBlock(box, node.item, d);
    if (!node.parts) return;
    if (node.axis === "rows") box.layoutVertically();
    node.parts.forEach((part, i) => {
      if (i) box.addSpacer(GAP);
      place(box, part);
    });
  };
  place(widget, split(design.items, { x: 0, y: 0, w: cols, h: rows }));
  return widget;
}

function drawBlock(box: WidgetStack, it: Item, d: HealthData) {
  const block = BLOCKS[it.block]!;
  const pad = block.plain ? 2 : it.w === 1 ? 8 : 10;
  const [vertical, horizontal] = [block.plain ? 1 : 8, pad];
  box.layoutVertically();
  box.setPadding(vertical, horizontal, vertical, horizontal);
  if (!block.plain) {
    box.backgroundColor = faint();
    box.cornerRadius = 14;
  }
  const name = hueOf(it);
  block.draw({
    box, d, o: optionsOf(it), cols: it.w, rows: it.h, hue: name, color: (alpha?: number) => hue(name, alpha),
    w: box.size.width - 2 * horizontal, h: box.size.height - 2 * vertical,
  });
}

// ---------- Lock Screen ----------

const LOCK_METRICS: string[] = ["sleep", "hrv", "eaten"];
const LOCK: Partial<Record<string, (widget: ListWidget, d: HealthData) => void>> = {
  accessoryRectangular(widget, d) {
    for (const id of LOCK_METRICS) {
      const line = row(widget, 5);
      icon(line, METRICS[id].icon, 12, Color.white());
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
    centered((line) => icon(line, METRICS.sleep!.icon, 11, Color.white()));
    centered((line) => text(line, sleep === null ? "–" : `${Math.floor(sleep / 60)}:${pad(sleep % 60)}`, Font.semiboldRoundedSystemFont(17), Color.white()));
  },
  accessoryInline(widget, d) {
    widget.addImage(SFSymbol.named(METRICS.sleep!.icon).image);
    widget.addText(`${format("sleep", d.now("sleep"))} · ${format("hrv", d.now("hrv"))}`);
  },
};

function messageWidget(symbol: string, message: string) {
  mode = "auto";
  const widget = new ListWidget();
  const lock = config.runsInAccessoryWidget;
  if (!lock) {
    widget.backgroundColor = tone("#ffffff", "#191919");
    widget.setPadding(16, 16, 16, 16);
    icon(widget, symbol, 20, hue("violet"));
    widget.addSpacer(8);
  }
  paragraph(widget, message, 13, lock ? Color.white() : ink());
  return widget;
}

// ---------- Running on the phone ----------

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const sameDesign = (a: Design, b: Design) => a.size === b.size && sameName(a.name, b.name);

/** Designs added on this phone, then the ones the Mac sent through iCloud, which win a name clash and count as newer. */
async function savedDesigns() {
  const sent = ((await cloud.read<unknown[]>("designs").catch(() => null)) ?? []).flatMap((design) => {
    try { return [checkDesign(design)]; } catch { return []; }
  });
  const here = files.read<Design[]>("designs") ?? [];
  return [...here.filter((design) => !sent.some((other) => sameDesign(design, other))), ...sent];
}

/** The design named in the widget's Parameter, or the newest saved one of its size, or the built-in one. */
function chooseDesign(designs: Design[], family: string, parameter?: string | null): Design {
  const fits = designs.filter((design) => design.size === family);
  if (parameter) {
    const named = fits.find((design) => sameName(design.name, String(parameter)));
    if (!named) throw new Error(`No ${family} design named "${parameter}"`);
    return named;
  }
  return fits[fits.length - 1] ?? (DEFAULTS as Partial<Record<string, Design>>)[family] ?? DEFAULTS.large;
}

async function runInWidget() {
  const family = config.widgetFamily ?? "large";
  const maxAge = args.widgetAction?.id === "refresh" ? 0 : 5 * MINUTE;
  let widget: ListWidget;
  try {
    const lock = LOCK[family];
    await adoptLogin();
    if (lock) {
      const { history } = await loadHistory([...new Set(LOCK_METRICS.flatMap((id) => METRICS[id]!.needs))], { maxAge, inWidget: true });
      lock((widget = new ListWidget()), new HealthData(history));
    } else {
      const design = chooseDesign(await savedDesigns(), family, args.widgetParameter);
      const { history } = await loadHistory(typesFor(design), { maxAge, inWidget: true });
      widget = drawDesign(design, new HealthData(history));
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    widget = error instanceof SignedOut ? messageWidget("person.crop.circle.badge.exclamationmark", "Sign in again from your Mac")
      : /design/.test(message) ? messageWidget("questionmark.square.dashed", message)
      : messageWidget("wifi.slash", "Can't reach Google Health");
  }
  widget.url = `${URLScheme.forRunningScript()}?show=today`;
  widget.refreshAfterDate = new Date(Date.now() + 30 * MINUTE);
  Script.setWidget(widget);
}

function ask(heading: string, message: string, actions: string[] = []) {
  const alert = new Alert();
  alert.title = heading;
  alert.message = message;
  actions.forEach((action) => alert.addAction(action));
  alert.addCancelAction("Close");
  return alert.presentAlert();
}

function parseLink(link: string | null): Record<string, string> {
  const query = /^scriptable:\/\/\/run\/[^?]+\?(.+)$/.exec((link ?? "").trim())?.[1];
  return query ? Object.fromEntries(query.split("&").map((pair) => pair.split("=").map(decodeURIComponent) as [string, string])) : {};
}

/** Lists instead of named fields keep the QR code small enough to scan. */
type PackedItem = [string, number, number, number, number, Item["options"]?];
type PackedDesign = [string, SizeName, string, PackedItem[]];
const packDesign = ({ name, size, theme, items }: Design): PackedDesign => [name, size, theme, items.map(({ block, x, y, w, h, options }): PackedItem => (options ? [block, x, y, w, h, options] : [block, x, y, w, h]))];
const unpackDesign = ([name, size, theme, items]: PackedDesign): Design => ({ name, size, theme, items: items.map(([block, x, y, w, h, options]) => ({ block, x, y, w, h, ...(options && { options }) })) });

/** Designs travel as base64url JSON. */
function readDesign(encoded: string) {
  const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
  let design: Design;
  try {
    design = unpackDesign(JSON.parse(Data.fromBase64String(base64 + "=".repeat((4 - (base64.length % 4)) % 4)).toRawString()));
  } catch {
    throw new Error("The design link is incomplete. Copy or scan it again.");
  }
  return checkDesign(design);
}

async function showDesign(design: Design) {
  const { history, problems } = await loadHistory(typesFor(design), { maxAge: MINUTE, inWidget: false });
  if (problems.length) await ask("Some data is missing", problems.join("\n"));
  const widget = drawDesign(design, new HealthData(history));
  await { small: () => widget.presentSmall(), medium: () => widget.presentMedium(), large: () => widget.presentLarge() }[design.size]();
}

/** Puts this phone's history on the clipboard, so the designer can preview with real numbers. */
async function copyHistory() {
  const { history, problems } = await loadHistory(Object.keys(TYPES) as TypeId[], { maxAge: 60 * MINUTE, inWidget: false });
  Pasteboard.copy(JSON.stringify({ fitgetHistory: 1, history }));
  await ask("Your data is copied", `Paste it into the designer on your Mac. It's your health data, so don't paste it anywhere else.${problems.length ? `\n\nNot available:\n${problems.join("\n")}` : ""}`);
}

async function runInApp() {
  await adoptLogin();
  let link: Record<string, string> = args.queryParameters ?? {};
  if (!link.code && !link.design && !Keychain.contains(LOGIN)) {
    const choice = await ask("Sign in to fitget", "On your Mac, run npm start in the fitget folder and choose Sign in with Google. If it showed you a QR code, scan it or copy its link and paste it here.", ["Paste link"]);
    if (choice === -1) return;
    link = parseLink(Pasteboard.paste());
    if (!link.code && !link.design) return void (await ask("No sign-in link found", "Copy the link from the page on your Mac and try again."));
  }
  if (link.code) {
    try {
      await signIn(link);
    } catch (error) {
      return void (await ask("Sign-in didn't work", error instanceof SignedOut ? "The QR code works once and expires quickly. Sign in again on your Mac for a new one." : error instanceof Error ? error.message : String(error)));
    }
    return showDesign(DEFAULTS.large);
  }
  if (link.show) return showDesign(chooseDesign(await savedDesigns(), "large"));
  if (!link.design) {
    const designs = await savedDesigns();
    const actions = [
      ...designs.map((design) => ({ label: `${design.name} (${design.size})`, run: () => showDesign(design) })),
      { label: "Today (built in)", run: () => showDesign(DEFAULTS.large) },
      { label: "Paste a design link", run: pasteDesign },
      { label: "Copy my data for the designer", run: copyHistory },
    ];
    const choice = await ask("fitget", "Pick a design to preview it.", actions.map((a) => a.label));
    return actions[choice]?.run();
  }
  return addDesign(link.design);
}

async function pasteDesign() {
  const { design } = parseLink(Pasteboard.paste());
  return design ? addDesign(design) : ask("No design link found", "In the designer, choose Send to iPhone, then Copy link.");
}

/** Saving a design under a name that exists at that size replaces it. */
async function addDesign(encoded: string) {
  const design = readDesign(encoded);
  const others = (files.read<Design[]>("designs") ?? []).filter((saved) => !sameDesign(saved, design));
  files.write("designs", [...others, design]);
  const signedIn = Keychain.contains(LOGIN);
  await ask(`"${design.name}" is saved`, `Add a ${design.size} Scriptable widget and set its Script to fitget. It shows your newest ${design.size} design.${signedIn ? "" : "\n\nfitget isn't signed in to Google yet. On your Mac, run npm start in the fitget folder and choose Sign in with Google."}`);
  if (signedIn) await showDesign(design);
}

if (typeof fitgetHost === "function") {
  fitgetHost({ METRICS, BLOCKS, SIZES, THEMES, HUES, TYPES, DEFAULTS, HealthData, addDays, localDay, GAP, PADDING, split, checkDesign, drawDesign, drawBlock, areaSize, widgetSize, packDesign, unpackDesign, optionsOf, hueOf, typesFor, format, rangeName, shortName });
} else {
  try {
    await (config.runsInWidget ? runInWidget() : runInApp());
  } catch (error) {
    if (config.runsInWidget) throw error;
    await ask("Something went wrong", error instanceof SignedOut ? `${error.message} On your Mac, run npm start in the fitget folder and choose Sign in with Google.` : error instanceof Error ? error.message : String(error));
  }
  Script.complete();
}

export {};
