// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-purple; icon-glyph: heartbeat;

// fitget: widgets built from your Google Health data. https://github.com/cr1m1/fitget
// Built from src/ by npm run build. Change that file instead.
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/engine/host.ts
var current = null;
function setHost(host2) {
  current = host2;
}
function host() {
  if (!current) throw new Error("fitget has no host yet. Call setHost() before using the engine.");
  return current;
}
var now = () => host().now();

// src/engine/dates.ts
var MINUTE = 6e4;
var DAY = 864e5;
var pad = (n) => String(n).padStart(2, "0");
var iso = (d) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
var civil = (day) => {
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  return { year, month, day: date };
};
var addDays = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
var localDay = (date) => iso({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });
var earlier = (a, b) => a < b ? a : b;
var later = (a, b) => a < b ? b : a;
var today = () => localDay(new Date(now()));

// src/engine/google.ts
var LOGIN = "fitget.login";
var HEALTH = "https://health.googleapis.com/v4/users/me/dataTypes";
var SignedOut = class extends Error {
};
var load = (key) => {
  const text2 = host().secrets.get(key);
  return text2 === null ? null : JSON.parse(text2);
};
var save = (key, value) => {
  host().secrets.set(key, JSON.stringify(value));
};
var signedIn = () => host().secrets.get(LOGIN) !== null;
async function send(url, { method = "GET", headers = {}, body } = {}) {
  const { status, json } = await host().fetch({ url, method, headers, timeout: 15, ...body && { body } });
  if (status === 200) return json;
  const failure = json;
  if (status === 401 || failure.error === "invalid_grant") throw new SignedOut("Your Google sign-in has expired.");
  throw new Error(`Google error ${status}: ${failure.error_description ?? (typeof failure.error === "object" ? failure.error.message : failure.error) ?? "no details"}`);
}
function requestToken(login, fields) {
  const form = { client_id: login.clientId, client_secret: login.clientSecret, ...fields };
  return send("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: Object.entries(form).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")
  });
}
function saveLogin(login, token) {
  const saved = {
    ...login,
    refreshToken: token.refresh_token ?? login.refreshToken ?? "",
    accessToken: token.access_token,
    expiresAt: now() + token.expires_in * 1e3
  };
  save(LOGIN, saved);
  return saved;
}
async function signIn({ code, verifier, redirect, id, secret }) {
  const login = { clientId: id ?? "", clientSecret: secret ?? "" };
  const token = await requestToken(login, {
    grant_type: "authorization_code",
    code: code ?? "",
    code_verifier: verifier ?? "",
    redirect_uri: redirect ?? ""
  });
  saveLogin(login, token);
}
async function accessToken() {
  const login = load(LOGIN);
  if (!login) throw new SignedOut("Not signed in.");
  if (login.expiresAt > now() + 6e4) return login.accessToken;
  const token = await requestToken(login, { grant_type: "refresh_token", refresh_token: login.refreshToken });
  return saveLogin(login, token).accessToken;
}
function checkClient(text2) {
  let file;
  try {
    file = JSON.parse(text2);
  } catch {
    throw new Error("That isn't a JSON file. Download the client's JSON from Google Cloud and try again.");
  }
  if (file?.web) throw new Error("That's a Web application client. fitget needs a Desktop app client: create one under Clients and download its JSON.");
  const client = file?.installed;
  if (!client) throw new Error("That isn't a Google OAuth client file. Download it from Clients in Google Auth Platform.");
  if (typeof client.client_id !== "string" || !client.client_id.endsWith(".apps.googleusercontent.com")) throw new Error("The file has no valid client ID. Download it again from Google Cloud.");
  if (typeof client.client_secret !== "string" || !client.client_secret) throw new Error("The file has no client secret. Create a new secret for the client in Google Cloud, then download the JSON again.");
  return { client_id: client.client_id, client_secret: client.client_secret, ...client.project_id && { project_id: client.project_id } };
}
var SCOPES = ["sleep", "health_metrics_and_measurements", "nutrition", "activity_and_fitness"].map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`);

// src/engine/datatypes.ts
var sum = (list) => list.reduce((a, b) => a + b, 0);
var seconds = (duration2) => parseFloat(duration2 ?? "0");
var num = (value) => typeof value === "number" ? value : null;
function daily(field, key, read) {
  return {
    kind: "points",
    field: `${field}.date`,
    span: 400,
    read: (point) => {
      const value = point[key];
      return value ? { [iso(value.date)]: read(value) } : {};
    }
  };
}
function totals(key, read, span = 90) {
  return { kind: "totals", span, read: (point) => {
    const value = point[key];
    return value ? read(value) : null;
  } };
}
var count = (value) => Number(value ?? 0);
function localTime(time, offset) {
  const at = Date.parse(time) + seconds(offset) * 1e3;
  return { day: new Date(at).toISOString().slice(0, 10), at };
}
function readNight({ sleep }) {
  const asleep = Number(sleep.summary?.minutesAsleep ?? 0);
  if (!asleep) return {};
  const { startTime, startUtcOffset, endTime, endUtcOffset } = sleep.interval;
  const end = localTime(endTime, endUtcOffset);
  const midnight = Date.parse(end.day);
  const stage = (type) => sum((sleep.summary?.stagesSummary ?? []).filter((s) => s.type === type).map((s) => Number(s.minutes ?? 0)));
  return {
    [end.day]: {
      asleep,
      deep: stage("DEEP"),
      rem: stage("REM"),
      light: stage("LIGHT"),
      awake: stage("AWAKE"),
      // Minutes from the wake-up day's midnight, so an evening bedtime is negative.
      start: Math.round((localTime(startTime, startUtcOffset).at - midnight) / MINUTE),
      end: Math.round((end.at - midnight) / MINUTE),
      longest: asleep
    }
  };
}
function joinNights(a, b) {
  const main = a.longest >= b.longest ? a : b;
  return {
    start: main.start,
    end: main.end,
    longest: main.longest,
    asleep: a.asleep + b.asleep,
    deep: a.deep + b.deep,
    rem: a.rem + b.rem,
    light: a.light + b.light,
    awake: a.awake + b.awake
  };
}
function readFood(log) {
  if (log.energy?.kcalSum === void 0) return null;
  const grams = (name) => log.nutrients?.find((n) => n.nutrient === name)?.quantity.gramsSum ?? 0;
  return {
    kcal: log.energy.kcalSum,
    carbs: log.totalCarbohydrate?.gramsSum ?? 0,
    fat: log.totalFat?.gramsSum ?? 0,
    protein: grams("PROTEIN"),
    fiber: grams("DIETARY_FIBER"),
    sugar: grams("SUGAR"),
    sodium: grams("SODIUM") * 1e3,
    caffeine: grams("CAFFEINE") * 1e3
  };
}
function readWorkout({ exercise: e }) {
  return {
    [localTime(e.interval.startTime, e.interval.startUtcOffset).day]: [{
      name: e.displayName || (e.exerciseType ?? "Workout").toLowerCase().replaceAll("_", " "),
      minutes: Math.round((e.activeDuration ? seconds(e.activeDuration) * 1e3 : Date.parse(e.interval.endTime) - Date.parse(e.interval.startTime)) / MINUTE)
    }]
  };
}
var TYPES = {
  sleep: { kind: "points", field: "sleep.interval.civil_end_time", span: 400, read: readNight, join: joinNights },
  exercise: { kind: "points", field: "exercise.interval.civil_start_time", span: 400, read: readWorkout, join: (a, b) => [...a, ...b] },
  "daily-heart-rate-variability": daily("daily_heart_rate_variability", "dailyHeartRateVariability", (v) => num(v.averageHeartRateVariabilityMilliseconds)),
  "daily-resting-heart-rate": daily("daily_resting_heart_rate", "dailyRestingHeartRate", (v) => Number(v.beatsPerMinute)),
  "daily-respiratory-rate": daily("daily_respiratory_rate", "dailyRespiratoryRate", (v) => num(v.breathsPerMinute)),
  "daily-oxygen-saturation": daily("daily_oxygen_saturation", "dailyOxygenSaturation", (v) => num(v.averagePercentage)),
  "daily-sleep-temperature-derivations": daily(
    "daily_sleep_temperature_derivations",
    "dailySleepTemperatureDerivations",
    (v) => {
      const [nightly, baseline] = [num(v.nightlyTemperatureCelsius), num(v.baselineTemperatureCelsius)];
      return nightly === null || baseline === null ? null : nightly - baseline;
    }
  ),
  "daily-vo2-max": daily("daily_vo2_max", "dailyVo2Max", (v) => num(v.vo2Max)),
  steps: totals("steps", (v) => count(v.countSum)),
  distance: totals("distance", (v) => count(v.millimetersSum) / 1e6),
  floors: totals("floors", (v) => count(v.countSum)),
  "active-zone-minutes": totals("activeZoneMinutes", (v) => sum(Object.values(v).map(Number))),
  "active-minutes": totals("activeMinutes", (v) => sum((v.activeMinutesRollupByActivityLevel ?? []).filter((l) => l.activityLevel !== "LIGHT").map((l) => count(l.activeMinutesSum))), 14),
  "sedentary-period": totals("sedentaryPeriod", (v) => seconds(v.durationSum) / 60),
  "total-calories": totals("totalCalories", (v) => num(v.kcalSum), 14),
  "active-energy-burned": totals("activeEnergyBurned", (v) => num(v.kcalSum)),
  "nutrition-log": totals("nutritionLog", (v) => readFood(v)),
  "hydration-log": totals("hydrationLog", (v) => num(v.amountConsumed?.millilitersSum)),
  weight: totals("weight", (v) => {
    const grams = num(v.weightGramsAvg);
    return grams ? grams / 1e3 : null;
  }),
  "body-fat": totals("bodyFat", (v) => num(v.bodyFatPercentageAvg))
};
async function fetchDays(type, start, end, headers) {
  const spec = TYPES[type];
  const days = {};
  const add = (found) => {
    for (const [day, value] of Object.entries(found)) {
      if (value === null || value === void 0) continue;
      const before = days[day];
      days[day] = spec.join && before !== void 0 ? spec.join(before, value) : value;
    }
  };
  for (let from2 = start; from2 < end; from2 = addDays(from2, spec.span)) {
    const to = earlier(addDays(from2, spec.span), end);
    let pageToken;
    do {
      if (spec.kind === "points") {
        const filter = `${spec.field} >= "${from2}" AND ${spec.field} < "${to}"`;
        const next = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
        const page = await send(`${HEALTH}/${type}/dataPoints:reconcile?filter=${encodeURIComponent(filter)}${next}`, { headers });
        for (const point of page.dataPoints ?? []) add(spec.read(point));
        pageToken = page.nextPageToken;
      } else {
        const body = { range: { start: { date: civil(from2) }, end: { date: civil(to) } }, ...pageToken && { pageToken } };
        const page = await send(`${HEALTH}/${type}/dataPoints:dailyRollUp`, { method: "POST", headers, body: JSON.stringify(body) });
        for (const point of page.rollupDataPoints ?? []) add({ [iso(point.civilStartTime.date)]: spec.read(point) });
        pageToken = page.nextPageToken;
      }
    } while (pageToken);
  }
  return days;
}

// src/engine/metrics.ts
var average = (list) => list.length ? sum(list) / list.length : null;
var spread = (list) => list.length ? Math.sqrt(average(list.map((v) => (v - (average(list) ?? 0)) ** 2)) ?? 0) : 0;
var clamp = (v, low, high) => Math.min(high, Math.max(low, v));
function from(type, get) {
  return { needs: [type], at: (d, day) => {
    const v = d.raw(type, day);
    return v === null ? null : get ? get(v) : v;
  } };
}
function unusual(d, id, day) {
  const value = d.on(id, day);
  const earlier2 = d.before(id, day, 28);
  if (value === null || earlier2.length < 7) return null;
  return (value - (average(earlier2) ?? 0)) / Math.max(spread(earlier2), Math.abs(average(earlier2) ?? 0) * 0.01, 0.05);
}
var SLEEP_GOAL = 480;
var METRICS = {
  sleep: { name: "Sleep", icon: "moon.fill", hue: "violet", unit: "duration", goal: SLEEP_GOAL, better: 1, ...from("sleep", (v) => v.asleep) },
  deep: { name: "Deep sleep", icon: "moon.stars.fill", hue: "violet", unit: "duration", goal: 90, better: 1, ...from("sleep", (v) => v.deep) },
  rem: { name: "REM sleep", icon: "sparkles", hue: "violet", unit: "duration", goal: 100, better: 1, ...from("sleep", (v) => v.rem) },
  light: { name: "Light sleep", icon: "moon", hue: "violet", unit: "duration", goal: 240, better: 0, ...from("sleep", (v) => v.light) },
  awake: { name: "Awake at night", icon: "eye.fill", hue: "magenta", unit: "duration", goal: 30, better: -1, ...from("sleep", (v) => v.awake) },
  efficiency: { name: "Sleep efficiency", icon: "gauge.with.needle", hue: "violet", unit: "%", goal: 90, better: 1, ...from("sleep", (v) => 100 * v.asleep / (v.asleep + v.awake)) },
  bedtime: { name: "Bedtime", icon: "bed.double.fill", hue: "violet", unit: "clock", better: 0, ...from("sleep", (v) => v.start) },
  wake: { name: "Wake-up", icon: "sunrise.fill", hue: "yellow", unit: "clock", better: 0, ...from("sleep", (v) => v.end) },
  hrv: { name: "HRV", icon: "waveform.path.ecg", hue: "aqua", unit: "ms", goal: 45, better: 1, ...from("daily-heart-rate-variability") },
  restingHr: { name: "Resting heart rate", short: "Resting HR", icon: "heart.fill", hue: "red", unit: "bpm", goal: 60, better: -1, ...from("daily-resting-heart-rate") },
  breathing: { name: "Breathing rate", short: "Breathing", icon: "lungs.fill", hue: "blue", unit: "/min", decimals: 1, better: 0, ...from("daily-respiratory-rate") },
  spo2: { name: "Blood oxygen", icon: "drop.fill", hue: "red", unit: "%", decimals: 1, better: 1, ...from("daily-oxygen-saturation") },
  skinTemp: { name: "Skin temperature", short: "Skin temp", icon: "thermometer.medium", hue: "orange", unit: "\xB0C", decimals: 1, signed: true, better: 0, ...from("daily-sleep-temperature-derivations") },
  vo2max: { name: "VO\u2082 max", icon: "wind", hue: "green", unit: "", decimals: 1, goal: 45, better: 1, ...from("daily-vo2-max") },
  steps: { name: "Steps", icon: "figure.walk", hue: "blue", unit: "", goal: 8e3, better: 1, total: true, ...from("steps") },
  distance: { name: "Distance", icon: "map.fill", hue: "blue", unit: "km", decimals: 1, goal: 6, better: 1, total: true, ...from("distance") },
  floors: { name: "Floors", icon: "figure.stairs", hue: "blue", unit: "", goal: 10, better: 1, total: true, ...from("floors") },
  zone: { name: "Zone minutes", icon: "bolt.heart.fill", hue: "green", unit: "min", goal: 22, better: 1, total: true, ...from("active-zone-minutes") },
  active: { name: "Active minutes", icon: "figure.run", hue: "green", unit: "min", goal: 30, better: 1, total: true, ...from("active-minutes") },
  sitting: { name: "Sitting", icon: "chair.fill", hue: "magenta", unit: "duration", goal: 600, better: -1, total: true, ...from("sedentary-period") },
  workout: { name: "Workouts", icon: "dumbbell.fill", hue: "green", unit: "min", goal: 30, better: 1, total: true, needs: ["exercise"], at: (d, day) => d.covers("exercise", day) ? sum((d.raw("exercise", day) ?? []).map((w) => w.minutes)) : null },
  burned: { name: "Calories burned", short: "Burned", icon: "flame.fill", hue: "red", unit: "kcal", goal: 2400, better: 0, total: true, ...from("total-calories") },
  activeKcal: { name: "Active calories", icon: "flame", hue: "red", unit: "kcal", goal: 500, better: 1, total: true, ...from("active-energy-burned") },
  eaten: { name: "Calories eaten", short: "Food", icon: "fork.knife", hue: "orange", unit: "kcal", goal: 2e3, better: 0, total: true, ...from("nutrition-log", (v) => v.kcal) },
  protein: { name: "Protein", icon: "fish.fill", hue: "orange", unit: "g", goal: 120, better: 1, total: true, ...from("nutrition-log", (v) => v.protein) },
  carbs: { name: "Carbs", icon: "leaf.fill", hue: "yellow", unit: "g", goal: 230, better: 0, total: true, ...from("nutrition-log", (v) => v.carbs) },
  fat: { name: "Fat", icon: "drop.circle.fill", hue: "magenta", unit: "g", goal: 70, better: 0, total: true, ...from("nutrition-log", (v) => v.fat) },
  fiber: { name: "Fiber", icon: "carrot.fill", hue: "green", unit: "g", goal: 30, better: 1, total: true, ...from("nutrition-log", (v) => v.fiber) },
  sugar: { name: "Sugar", icon: "birthday.cake.fill", hue: "magenta", unit: "g", goal: 50, better: -1, total: true, ...from("nutrition-log", (v) => v.sugar) },
  sodium: { name: "Sodium", icon: "circle.grid.3x3.fill", hue: "blue", unit: "mg", goal: 2300, better: -1, total: true, ...from("nutrition-log", (v) => v.sodium) },
  caffeine: { name: "Caffeine", icon: "cup.and.saucer.fill", hue: "orange", unit: "mg", goal: 400, better: -1, total: true, ...from("nutrition-log", (v) => v.caffeine) },
  water: { name: "Water", icon: "waterbottle.fill", hue: "blue", unit: "ml", goal: 2e3, better: 1, total: true, ...from("hydration-log") },
  weight: { name: "Weight", icon: "scalemass.fill", hue: "aqua", unit: "kg", decimals: 1, better: 0, ...from("weight") },
  bodyFat: { name: "Body fat", icon: "percent", hue: "aqua", unit: "%", decimals: 1, better: 0, ...from("body-fat") },
  // Worked out here. Google Health doesn't show these.
  balance: {
    name: "Calorie balance",
    icon: "plusminus",
    hue: "orange",
    unit: "kcal",
    signed: true,
    better: 0,
    total: true,
    derived: "Calories eaten minus calories burned",
    needs: ["nutrition-log", "total-calories"],
    at: (d, day) => {
      const [i, o] = [d.on("eaten", day), d.on("burned", day)];
      return i === null || o === null ? null : i - o;
    }
  },
  recovery: {
    name: "Recovery",
    icon: "battery.100percent",
    hue: "green",
    unit: "%",
    goal: 70,
    better: 1,
    derived: "HRV (40%) and resting heart rate (25%) against your last four weeks, plus sleep against 8 hours (35%)",
    needs: ["sleep", "daily-heart-rate-variability", "daily-resting-heart-rate"],
    at: (d, day) => {
      const [hrv, heart, sleep] = [unusual(d, "hrv", day), unusual(d, "restingHr", day), d.on("sleep", day)];
      if (hrv === null || heart === null || sleep === null) return null;
      const part = (z) => clamp(60 + 20 * z, 0, 100);
      return 0.4 * part(hrv) + 0.25 * part(-heart) + 0.35 * clamp(100 * sleep / SLEEP_GOAL, 0, 100);
    }
  },
  debt: {
    name: "Sleep debt",
    icon: "hourglass",
    hue: "magenta",
    unit: "duration",
    better: -1,
    derived: "Sleep missed against 8 hours a night over 14 days, less any extra sleep",
    needs: ["sleep"],
    at: (d, day) => {
      const nights = d.before("sleep", addDays(day, 1), 14);
      return nights.length < 7 ? null : Math.max(0, sum(nights.map((v) => SLEEP_GOAL - v)));
    }
  },
  regularity: {
    name: "Bedtime drift",
    icon: "metronome.fill",
    hue: "violet",
    unit: "min",
    better: -1,
    derived: "How much your bedtime varies over 14 nights (standard deviation)",
    needs: ["sleep"],
    at: (d, day) => {
      const nights = d.before("bedtime", addDays(day, 1), 14);
      return nights.length < 7 ? null : spread(nights);
    }
  },
  load: {
    name: "Training load",
    icon: "chart.line.uptrend.xyaxis",
    hue: "green",
    unit: "\xD7",
    decimals: 2,
    better: 0,
    derived: "Average daily zone minutes this week divided by the last four weeks. 1.00 means steady",
    needs: ["active-zone-minutes"],
    at: (d, day) => {
      const month = d.before("zone", day, 28);
      return month.length < 14 || !average(month) ? null : (average(d.before("zone", day, 7)) ?? 0) / (average(month) ?? 1);
    }
  }
};
function metricById(id) {
  const found = METRICS[id];
  if (!found) throw new Error(`fitget has no metric called "${id}".`);
  return found;
}
var HealthData = class {
  history;
  today;
  fetchedAt;
  cache = {};
  constructor(history, day = today()) {
    this.history = history;
    this.today = day;
    const times = Object.values(history).map((h) => h.fetchedAt);
    this.fetchedAt = times.length ? Math.min(...times) : now();
  }
  covers(type, day) {
    return this.history[type] !== void 0 && day >= this.history[type].since;
  }
  raw(type, day) {
    return this.history[type]?.days[day] ?? null;
  }
  on(id, day) {
    const cache = this.cache[id] ??= {};
    const known = cache[day];
    return known !== void 0 ? known : cache[day] = metricById(id).at(this, day);
  }
  /**
   * Today's value. Sleep and vitals only arrive once you wake up, so until then this is yesterday's.
   * Running totals such as steps start again at midnight, so they never fall back.
   */
  now(id) {
    return this.on(id, this.dayOf(id));
  }
  /** The day now() reads. */
  dayOf(id) {
    const yesterday = addDays(this.today, -1);
    return !metricById(id).total && this.on(id, this.today) === null && this.on(id, yesterday) !== null ? yesterday : this.today;
  }
  /** Whether now() is still showing yesterday. */
  waiting(id) {
    return this.dayOf(id) !== this.today;
  }
  /** The last n days, oldest first, ending today. */
  days(n) {
    return Array.from({ length: n }, (_, i) => addDays(this.today, i - n + 1));
  }
  series(id, n) {
    return this.days(n).map((day) => this.on(id, day));
  }
  /** Known values in the n days before a day. */
  before(id, day, n) {
    const values = [];
    for (let i = n; i > 0; i--) {
      const v = this.on(id, addDays(day, -i));
      if (v !== null) values.push(v);
    }
    return values;
  }
  /** The average of the last n finished days, skipping the last `skip`. */
  mean(id, n, skip = 0) {
    return average(this.before(id, addDays(this.today, metricById(id).total ? -skip : 1 - skip), n));
  }
  usual(id) {
    const values = this.before(id, this.today, 28);
    return values.length < 3 ? null : average(values);
  }
};

// src/engine/format.ts
var minus = (string) => /[1-9]/.test(string) ? string.replace("-", "\u2212") : string.replace("-", "");
var plain = (n, decimals = 0) => minus(n.toLocaleString([], { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
var duration = (minutes) => {
  const m = Math.round(minutes);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
};
var clockTime = (minutes) => new Date(2e3, 0, 1, 0, Math.round(minutes)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
var shortName = (id) => metricById(id).short ?? metricById(id).name;
function format(id, value) {
  const { unit, decimals = 0, signed } = metricById(id);
  if (value === null) return "\u2013";
  if (unit === "duration") return duration(value);
  if (unit === "clock") return clockTime(value);
  const number = `${signed && value > 0 ? "+" : ""}${plain(value, decimals)}`;
  return unit === "%" || unit === "\xD7" || unit === "/min" ? `${number}${unit}` : unit ? `${number} ${unit}` : number;
}
function difference(id, change) {
  const { unit } = metricById(id);
  const size = unit === "duration" || unit === "clock" ? duration(Math.abs(change)) : format(id, Math.abs(change)).replace("+", "");
  return `${!/[1-9]/.test(size) ? "\xB1" : change < 0 ? "\u2212" : "+"}${size}`;
}
var dayName = (day, weekday = "short") => (/* @__PURE__ */ new Date(`${day}T12:00`)).toLocaleDateString([], { weekday });
var monthName = (day) => (/* @__PURE__ */ new Date(`${day}T12:00`)).toLocaleDateString([], { month: "short" });
function updatedAt(d) {
  const at = new Date(d.fetchedAt);
  return localDay(at) === d.today ? at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : at.toLocaleDateString([], { day: "numeric", month: "short" });
}

// src/engine/palette.ts
var HUES = {
  violet: ["#6a4ce2", "#9887ef"],
  aqua: ["#00b894", "#00a888"],
  orange: ["#f47230", "#e76624"],
  blue: ["#257de0", "#338ced"],
  magenta: ["#ee7fac", "#e24d8b"],
  yellow: ["#f2a600", "#d28e05"],
  green: ["#008a17", "#0aac23"],
  red: ["#ec4647", "#eb6263"]
};
var AUTO_THEME = { name: "Automatic", mode: "auto" };
var THEMES = {
  auto: AUTO_THEME,
  black: { name: "Black", mode: "dark", colors: ["#000000", "#000000"] },
  night: { name: "Night", mode: "dark", colors: ["#1c2350", "#0b0d1f"] },
  forest: { name: "Forest", mode: "dark", colors: ["#14463c", "#081d1a"] },
  plum: { name: "Plum", mode: "dark", colors: ["#4a1942", "#1b0a1e"] },
  sand: { name: "Sand", mode: "light", colors: ["#fbf3e4", "#f1dfc4"] },
  sky: { name: "Sky", mode: "light", colors: ["#e4f1ff", "#c3dcf7"] },
  glass: { name: "Glass", mode: "dark", transparent: true }
};

// src/engine/look.ts
var mode = "auto";
var setMode = (next) => {
  mode = next;
};
function tone(light, dark, alpha = 1) {
  if (mode === "auto") return Color.dynamic(new Color(light, alpha), new Color(dark, alpha));
  return new Color(mode === "light" ? light : dark, alpha);
}
var ink = () => tone("#191919", "#efefef");
var muted = () => tone("#5f5f5f", mode === "dark" ? "#c4c4c8" : "#9c9c9c");
var faint = () => tone("#191919", "#ffffff", mode === "dark" ? 0.12 : 0.07);
var hue = (name, alpha = 1) => tone(...HUES[name], alpha);
function column(parent) {
  const stack = parent.addStack();
  stack.layoutVertically();
  return stack;
}
function row(parent, spacing = 0) {
  const stack = parent.addStack();
  stack.centerAlignContent();
  stack.spacing = spacing;
  return stack;
}
function text(parent, string, font, color = ink()) {
  const label = parent.addText(string);
  label.font = font;
  label.textColor = color;
  label.lineLimit = 1;
  label.minimumScaleFactor = 0.6;
  return label;
}
var small = (parent, string, color = muted(), size = 11) => text(parent, string, Font.mediumSystemFont(size), color);
function paragraph(parent, string, size = 12, color = ink(), lines = 0) {
  const label = text(parent, string, Font.mediumSystemFont(size), color);
  label.lineLimit = lines;
  return label;
}
function icon(parent, name, size, color) {
  const symbol = SFSymbol.named(name);
  symbol.applyFont(Font.semiboldSystemFont(size));
  const image = parent.addImage(symbol.image);
  image.imageSize = new Size(size + 3, size + 3);
  image.tintColor = color;
}
function heading(b, name, symbol, note) {
  const line = row(b.box, 4);
  icon(line, symbol, 10, b.color());
  small(line, name);
  line.addSpacer();
  if (note) small(line, note, muted(), 10);
  return line;
}
function figure(parent, value, size, color = ink()) {
  const line = parent.addStack();
  line.bottomAlignContent();
  line.size = new Size(0, Math.ceil(size * 1.2));
  const unitSize = Math.max(9, Math.round(size * 0.56));
  (value.match(/[+−]?[\d.,:\s\u00a0\u202f]*\d|[^\d\s+−]+/g) ?? []).forEach((part, i) => {
    const isUnit = !/\d/.test(part) && part !== "\u2013";
    if (i) line.addSpacer(isUnit ? 1.5 : size * 0.16);
    const box = line.addStack();
    if (isUnit) box.setPadding(0, 0, (size - unitSize) * 0.22, 0);
    text(box, part.trim(), Font.semiboldRoundedSystemFont(isUnit ? unitSize : size), isUnit ? muted() : color);
  });
}
function figureSize(value, width, most) {
  const count2 = (pattern) => (value.match(pattern) ?? []).length;
  const needed = count2(/\d/g) * most * 0.62 + count2(/[.,:+−]/g) * most * 0.27 + count2(/[a-z%°]/gi) * 7 + count2(/\s/g) * 2;
  return Math.min(most, Math.max(9, Math.floor(most * width / needed)));
}
function bar(parent, width, height, color, radius = Math.min(width, height) / 2) {
  const shape = parent.addStack();
  shape.size = new Size(Math.max(width, 1), height);
  shape.backgroundColor = color;
  shape.cornerRadius = radius;
}
function drawing(parent, width, height, hueName, draw) {
  const context = new DrawContext();
  context.size = new Size(width, height);
  context.opaque = false;
  context.respectScreenScale = true;
  draw({
    line(points, thickness, alpha = 1) {
      const path = new Path();
      points.forEach(([x, y], i) => {
        if (i) path.addLine(new Point(x, y));
        else path.move(new Point(x, y));
      });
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
    }
  });
  const image = parent.addImage(context.getImage());
  image.imageSize = new Size(width, height);
  image.tintColor = hue(hueName);
}
function ring(parent, share, diameter, thickness, color, track = faint()) {
  const stack = parent.addProgress(clamp(share * 100, 0, 100), { style: "circular", progressColor: color, trackColor: track, thickness });
  stack.size = new Size(diameter, diameter);
  stack.centerAlignContent();
  return stack;
}

// src/engine/charts.ts
function buckets(d, id, range, { months = false } = {}) {
  const days = d.days(range);
  if (range <= 31) return days.map((day) => ({ day, value: d.on(id, day), current: day === d.today, label: dayName(day, "narrow") }));
  const groups = [];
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
function barChart(parent, list, hueName, width, height, { labels = false, goal } = {}) {
  const plot = height - (labels ? 14 : 0);
  const values = list.map((p) => p.value ?? 0);
  const top = Math.max(...values, goal ?? 0, 1e-9);
  const slot = width / list.length;
  const thick = Math.min(24, slot * (list.length > 20 ? 0.72 : 0.68));
  drawing(parent, width, plot, hueName, (pen) => {
    list.forEach(({ value, current: current2 }, i) => {
      const tall = value === null ? 2 : Math.max(2, value / top * plot);
      pen.block(i * slot + (slot - thick) / 2, plot - tall, thick, tall, 4, value === null ? 0.15 : current2 ? 1 : 0.38);
    });
    if (goal) for (let x = 0; x < width; x += 7) pen.line([[x, plot - goal / top * plot + 0.5], [Math.min(width, x + 4), plot - goal / top * plot + 0.5]], 1, 0.7);
  });
  if (!labels) return;
  const line = parent.addStack();
  for (const { label, current: current2 } of list) {
    const box = line.addStack();
    box.size = new Size(slot, 14);
    box.centerAlignContent();
    box.addSpacer();
    small(box, label || " ", current2 ? ink() : muted(), 9);
    box.addSpacer();
  }
}
function lineChart(parent, list, hueName, width, height, { band } = {}) {
  const known = list.map((p) => p.value).filter((v) => v !== null);
  if (known.length < 2) return void small(parent, "Not enough days yet");
  const edges = band ? [...known, ...band] : known;
  const low = Math.min(...edges);
  const span = Math.max(...edges) - low || 1;
  const x = (i) => 4 + i / (list.length - 1) * (width - 8);
  const y = (v) => 5 + (1 - (v - low) / span) * (height - 10);
  drawing(parent, width, height, hueName, (pen) => {
    if (band) pen.block(0, y(band[1]), width, Math.max(2, y(band[0]) - y(band[1])), 4, 0.16);
    const points = list.flatMap(({ value }, i) => value === null ? [] : [[x(i), y(value)]]);
    pen.line(points, 2);
    const end = points[points.length - 1];
    if (end) pen.dot(end[0], end[1], 4);
  });
}
function usualBand(d, id) {
  const values = d.before(id, d.today, 60);
  return values.length < 10 ? null : [(average(values) ?? 0) - spread(values), (average(values) ?? 0) + spread(values)];
}
var STAGES = [["deep", "Deep", 1], ["rem", "REM", 0.6], ["light", "Light", 0.3]];
function splitBar(parent, parts, width, height = 8) {
  const shown = parts.filter((p) => p.value > 0);
  if (!shown.length) {
    bar(parent, width, height, faint());
    return;
  }
  const room2 = width - 2 * (shown.length - 1);
  const total = sum(shown.map((p) => p.value));
  const line = row(parent, 2);
  for (const { value, color } of shown) bar(line, Math.max(4, value / total * room2), height, color);
}
function legend(parent, parts) {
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
function refreshControl(parent, d) {
  const control = row(parent, 3);
  small(control, updatedAt(d), muted(), 10);
  icon(control, "arrow.clockwise", 8, muted());
  control.setAction("Refresh", { id: "refresh" });
}

// src/engine/blocks.ts
var ALL = Object.keys(METRICS);
var WITH_GOAL = ALL.filter((id) => metricById(id).goal);
var COUNTABLE = ALL.filter((id) => metricById(id).unit !== "clock" && !metricById(id).signed);
var RANGES = [7, 14, 30, 90, 365];
var rangeName = (range) => ({ 7: "7 days", 14: "14 days", 30: "30 days", 90: "3 months", 365: "1 year" })[range] ?? `${range} days`;
var metricOption = (value, list = ALL) => ({ kind: "metric", value, list });
var rangeOption = (value, list = RANGES) => ({ kind: "range", value, list });
var goalOption = { kind: "goal" };
var goalOf = (o) => o.goal ?? metricById(o.metric).goal ?? 1;
var met = (id, value, goal) => value !== null && (metricById(id).better < 0 ? value <= goal : value >= goal);
function reading(b, id, size) {
  const value = b.d.now(id);
  if (value === null) return void small(b.box, "No data yet");
  figure(b.box, format(id, value), size, b.d.waiting(id) ? muted() : ink());
}
var noteFor = (b, id, note) => b.d.waiting(id) ? "Yesterday" : note;
var BLOCKS = {
  // ----- Any metric -----
  number: {
    name: "Number",
    group: "Charts",
    about: "Today's value, with your usual next to it",
    sizes: [[1, 1], [2, 1]],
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
    }
  },
  trend: {
    name: "Trend line",
    group: "Charts",
    about: "The shape over time, with your usual range shaded",
    sizes: [[2, 1], [2, 2], [4, 1], [4, 2]],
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
        lineChart(line, list, b.hue, b.w * (b.cols === 4 ? 0.66 : 0.4), b.h - 4, { band });
        return;
      }
      heading(b, shortName(metric), metricById(metric).icon, noteFor(b, metric, rangeName(range)));
      b.box.addSpacer(2);
      reading(b, metric, 22);
      b.box.addSpacer();
      lineChart(b.box, list, b.hue, b.w, b.h - 54, { band });
    }
  },
  bars: {
    name: "Bars",
    group: "Charts",
    about: "Days, weeks or months side by side",
    sizes: [[2, 1], [2, 2], [4, 1], [4, 2]],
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
        barChart(line, list, b.hue, b.w * (b.cols === 4 ? 0.66 : 0.4), b.h - 4);
        return;
      }
      heading(b, shortName(metric), metricById(metric).icon, noteFor(b, metric, mean === null ? null : `Avg ${format(metric, mean)}`));
      b.box.addSpacer(2);
      reading(b, metric, 22);
      b.box.addSpacer();
      barChart(b.box, list, b.hue, b.w, b.h - 54, { labels: range === 7 || range === 365 || range === 14 && b.cols === 4 });
    }
  },
  goal: {
    name: "Goal ring",
    group: "Charts",
    about: "How close today is to your goal",
    sizes: [[1, 1], [2, 1], [2, 2]],
    options: { metric: metricOption("steps", WITH_GOAL), goal: goalOption },
    draw(b) {
      const { metric } = b.o;
      const goal = goalOf(b.o);
      const value = b.d.now(metric);
      const share = value === null ? 0 : value / goal;
      if (b.cols === 1 || b.rows === 2) {
        const side2 = b.cols === 1 ? Math.min(b.w, b.h) : Math.min(b.w, b.h - 34);
        if (b.rows === 2) {
          heading(b, shortName(metric), metricById(metric).icon);
          b.box.addSpacer();
        }
        const line2 = row(b.box);
        line2.size = new Size(b.w, side2);
        line2.addSpacer();
        const inside2 = ring(line2, share, side2 - 4, b.cols === 1 ? 5 : 9, b.color());
        if (b.cols === 1) icon(inside2, metricById(metric).icon, 14, b.color());
        else figure(inside2, `${Math.round(share * 100)}%`, 20);
        line2.addSpacer();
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
    }
  },
  calendar: {
    name: "Calendar",
    group: "Charts",
    about: "Months at a glance. Stronger color is a higher value",
    sizes: [[2, 2], [4, 1], [4, 2]],
    options: { metric: metricOption("steps") },
    draw(b) {
      const { metric } = b.o;
      const plot = b.h - 20;
      const cell = plot / 7;
      const weeks = Math.floor((b.w + 2) / cell);
      const weekday = ((/* @__PURE__ */ new Date(`${b.d.today}T12:00`)).getDay() + 6) % 7;
      const days = b.d.days((weeks - 1) * 7 + weekday + 1);
      const values = days.map((day) => b.d.on(metric, day));
      const known = values.filter((v) => v !== null).sort((x, y) => x - y);
      heading(b, shortName(metric), metricById(metric).icon, `${weeks} weeks`);
      b.box.addSpacer();
      drawing(b.box, b.w, plot, b.hue, (pen) => {
        const inset = (b.w - weeks * cell) / 2;
        values.forEach((value, i) => {
          const step = value === null ? 0.08 : [0.25, 0.45, 0.7, 1][Math.min(3, Math.floor(4 * known.indexOf(value) / known.length))];
          pen.block(inset + Math.floor(i / 7) * cell, i % 7 * cell, cell - 2, cell - 2, 3, step);
        });
      });
    }
  },
  compare: {
    name: "Then and now",
    group: "Charts",
    about: "This period against the one before it",
    sizes: [[2, 1], [2, 2]],
    options: { metric: metricOption("steps", COUNTABLE), range: rangeOption(7, [7, 30, 90]) },
    draw(b) {
      const { metric, range } = b.o;
      const now2 = b.d.mean(metric, range);
      const before = b.d.mean(metric, range, range);
      if (now2 === null || before === null) {
        heading(b, shortName(metric), metricById(metric).icon);
        b.box.addSpacer();
        return void small(b.box, "Not enough days yet");
      }
      heading(b, shortName(metric), metricById(metric).icon, b.rows === 2 ? "Daily average" : rangeName(range));
      b.box.addSpacer();
      if (b.rows === 1) {
        const line = b.box.addStack();
        line.bottomAlignContent();
        figure(line, format(metric, now2), 20);
        line.addSpacer();
        return void small(line, difference(metric, now2 - before), ink(), 12);
      }
      figure(b.box, difference(metric, now2 - before), 24);
      b.box.addSpacer();
      const top = Math.max(now2, before, 1e-9);
      for (const [label, value, alpha] of [[`Last ${rangeName(range)}`, now2, 1], ["Before that", before, 0.38]]) {
        const line = row(b.box);
        small(line, label, muted(), 10);
        line.addSpacer();
        small(line, format(metric, value), ink(), 10);
        b.box.addSpacer(2);
        bar(b.box, Math.max(4, value / top * b.w), 7, b.color(alpha));
        b.box.addSpacer(5);
      }
    }
  },
  records: {
    name: "Range",
    group: "Charts",
    about: "Your lowest, average and highest day",
    sizes: [[2, 1], [2, 2], [4, 1]],
    options: { metric: metricOption("restingHr"), range: rangeOption(90) },
    draw(b) {
      const { metric, range } = b.o;
      const values = b.d.before(metric, b.d.today, range);
      heading(b, shortName(metric), metricById(metric).icon, rangeName(range));
      b.box.addSpacer();
      if (!values.length) return void small(b.box, "No data yet");
      const parts = [["Low", Math.min(...values)], ["Average", average(values) ?? 0], ["High", Math.max(...values)]];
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
    }
  },
  streak: {
    name: "Streak",
    group: "Charts",
    about: "Days in a row at your goal",
    sizes: [[1, 1], [2, 1], [4, 1]],
    options: { metric: metricOption("steps", WITH_GOAL), goal: goalOption },
    draw(b) {
      const { metric } = b.o;
      const goal = goalOf(b.o);
      const hit = (day) => met(metric, b.d.on(metric, day), goal);
      let count2 = hit(b.d.today) ? 1 : 0;
      for (let i = 1; hit(addDays(b.d.today, -i)); i++) count2++;
      if (b.cols === 1) {
        icon(b.box, metricById(metric).icon, 12, b.color());
        b.box.addSpacer();
        figure(b.box, `${count2} d`, 18);
        return void small(b.box, "Streak", muted(), 9);
      }
      heading(b, `${shortName(metric)} streak`, "flame.fill", `Goal ${format(metric, goal)}`);
      b.box.addSpacer();
      const line = row(b.box);
      figure(line, `${count2} ${count2 === 1 ? "day" : "days"}`, 20);
      line.addSpacer();
      const days = b.d.days(b.cols === 4 ? 21 : 7);
      drawing(line, days.length * 8, 8, b.hue, (pen) => {
        days.forEach((day, i) => {
          pen.dot(i * 8 + 4, 4, 3, hit(day) ? 1 : 0.2);
        });
      });
    }
  },
  weekdays: {
    name: "Weekday pattern",
    group: "Charts",
    about: "Your average Monday to Sunday",
    sizes: [[2, 2], [4, 1], [4, 2]],
    options: { metric: metricOption("steps", COUNTABLE), range: rangeOption(90, [30, 90, 365]) },
    draw(b) {
      const { metric, range } = b.o;
      const groups = Array.from({ length: 7 }, () => []);
      for (let i = 1; i <= range; i++) {
        const day = addDays(b.d.today, -i);
        const value = b.d.on(metric, day);
        if (value !== null) groups[((/* @__PURE__ */ new Date(`${day}T12:00`)).getDay() + 6) % 7]?.push(value);
      }
      const means = groups.map(average);
      const best = means.indexOf(Math.max(...means.filter((v) => v !== null)));
      const list = means.map((value, i) => ({ day: `2024-01-0${i + 1}`, value, current: i === best, label: dayName(`2024-01-0${i + 1}`, "narrow") }));
      heading(b, shortName(metric), metricById(metric).icon, rangeName(range));
      if (best < 0) {
        b.box.addSpacer();
        return void small(b.box, "No data yet");
      }
      if (b.rows === 2) {
        b.box.addSpacer(3);
        paragraph(b.box, `${dayName(`2024-01-0${best + 1}`, "long")} is highest`, 13, ink(), 1);
        small(b.box, `${format(metric, means[best] ?? null)} on average`, muted(), 10);
      }
      b.box.addSpacer();
      barChart(b.box, list, b.hue, b.w, b.h - (b.rows === 2 ? 56 : 20), { labels: true });
    }
  },
  table: {
    name: "Long view",
    group: "Overview",
    about: "Several metrics across today, a week, a month and longer",
    sizes: [[4, 2], [4, 4]],
    options: { set: { kind: "choice", value: "Overview", list: ["Overview", "Sleep", "Body", "Activity", "Food"] } },
    needs: ({ set }) => TABLES[set] ?? [],
    draw(b) {
      const ids = (TABLES[b.o.set] ?? []).slice(0, b.rows === 4 ? 9 : 5);
      const name = b.w * 0.3;
      const cell = (b.w - name) / 4;
      const line = (label, cells, first) => {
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
        line(
          (head) => {
            icon(head, metricById(id).icon, 9, hue(metricById(id).hue));
            small(head, shortName(id), ink(), 11);
          },
          [b.d.now(id), ...[7, 30, 365].map((n) => b.d.mean(id, n))].map((v) => metricById(id).unit === "kcal" || metricById(id).unit === "ml" ? v === null ? "\u2013" : format(id, v).split(" ")[0] ?? "" : format(id, v))
        );
      }
    }
  },
  changes: {
    name: "What changed",
    group: "Overview",
    about: "The biggest shifts this week against your last month",
    sizes: [[2, 2], [4, 2]],
    needs: () => CHANGE_METRICS,
    draw(b) {
      const found = CHANGE_METRICS.flatMap((id) => {
        const month = b.d.before(id, addDays(b.d.today, -7), 28);
        const week = b.d.mean(id, 7);
        if (month.length < 10 || week === null) return [];
        return [{ id, change: week - (average(month) ?? 0), size: Math.abs(week - (average(month) ?? 0)) / Math.max(spread(month), 1e-6) }];
      }).sort((x, y) => y.size - x.size);
      heading({ ...b, color: muted }, "What changed", "arrow.up.arrow.down", b.cols === 4 ? "This week against the 4 before" : null);
      if (!found.length) {
        b.box.addSpacer();
        return void small(b.box, "Needs two weeks of data");
      }
      for (const { id, change } of found.slice(0, b.cols === 4 ? 4 : 3)) {
        b.box.addSpacer();
        const line = row(b.box, 5);
        icon(line, metricById(id).icon, 11, hue(metricById(id).hue));
        small(line, shortName(id), ink(), 12);
        line.addSpacer();
        text(line, difference(id, change), Font.semiboldRoundedSystemFont(14));
      }
    }
  },
  link: {
    name: "Connection",
    group: "Overview",
    about: "Does one thing go with another? Compares your high and low days",
    sizes: [[2, 2], [4, 1], [4, 2]],
    options: {
      metric: metricOption("steps"),
      other: metricOption("sleep"),
      when: { kind: "choice", value: "Next day", list: ["Same day", "Next day"] },
      range: rangeOption(90, [30, 90, 365])
    },
    draw(b) {
      const { metric, other, when, range } = b.o;
      const pairs = [];
      for (let i = range; i > 0; i--) {
        const day = addDays(b.d.today, -i);
        const [x, y] = [b.d.on(metric, day), b.d.on(other, when === "Next day" ? addDays(day, 1) : day)];
        if (x !== null && y !== null) pairs.push([x, y]);
      }
      heading(b, `${shortName(metric)} \u2192 ${shortName(other)}`, "link", b.cols === 4 ? rangeName(range) : null);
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
    }
  },
  // ----- Sleep -----
  today: {
    name: "Today",
    group: "Overview",
    about: "Sleep, HRV and food in one small block",
    sizes: [[2, 2]],
    plain: true,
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
      for (const [id, empty] of [["hrv", "No HRV yet"], ["eaten", "No food logged"]]) {
        const line = row(b.box, 6);
        icon(line, metricById(id).icon, 12, hue(metricById(id).hue));
        if (b.d.now(id) === null) small(line, empty, muted(), 12);
        else figure(line, format(id, b.d.now(id)), 16);
        if (id === "hrv") b.box.addSpacer(3);
      }
    }
  },
  sleep: {
    name: "Last night",
    group: "Sleep",
    about: "Time asleep and your sleep stages",
    sizes: [[2, 2], [4, 2]],
    plain: true,
    needs: () => ["sleep"],
    draw(b) {
      const top = heading(b, b.d.waiting("sleep") ? "Yesterday" : "Sleep", metricById("sleep").icon);
      refreshControl(top, b.d);
      const sleep = b.d.now("sleep");
      const show = (parent, size) => {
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
    }
  },
  schedule: {
    name: "Sleep schedule",
    group: "Sleep",
    about: "When you slept each night this week",
    sizes: [[2, 2], [4, 2]],
    needs: () => ["bedtime", "wake"],
    draw(b) {
      const nights = b.d.days(7).map((day) => ({ day, start: b.d.on("bedtime", day), end: b.d.on("wake", day) }));
      const known = nights.flatMap(({ start, end }) => start === null || end === null ? [] : [{ start, end }]);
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
      drawing(line, wide, plot, b.hue, (pen) => {
        nights.forEach(({ start, end, day }, i) => {
          if (start === null || end === null) return;
          const x = (m) => (m - first) / (last - first) * wide;
          const thick = Math.min(10, plot / 7 - 3);
          pen.block(x(start), (i + 0.5) * (plot / 7) - thick / 2, x(end) - x(start), thick, thick / 2, day === b.d.today ? 1 : 0.4);
        });
      });
      const foot = row(b.box);
      foot.addSpacer(labelWidth);
      small(foot, clockTime(first), muted(), 9);
      foot.addSpacer();
      small(foot, clockTime(last), muted(), 9);
    }
  },
  debt: {
    name: "Sleep debt",
    group: "Sleep",
    about: "Sleep you've missed in two weeks",
    sizes: [[2, 1], [2, 2]],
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
    }
  },
  tonight: {
    name: "Bedtime tonight",
    group: "Sleep",
    about: "When to sleep to get 8 hours and pay back some debt",
    sizes: [[2, 1]],
    needs: () => ["wake", "debt", "efficiency"],
    draw(b) {
      const wake = average(b.d.before("wake", addDays(b.d.today, 1), 14));
      heading(b, "Tonight", "bed.double.fill", wake === null ? null : `Up ${clockTime(Math.round(wake / 5) * 5)}`);
      b.box.addSpacer();
      if (wake === null) return void small(b.box, "No sleep yet");
      const extra = Math.min(45, (b.d.now("debt") ?? 0) / 10);
      const inBed = (SLEEP_GOAL + extra) / ((b.d.mean("efficiency", 14) ?? 92) / 100);
      figure(b.box, clockTime(Math.round((wake - inBed) / 5) * 5), 20);
    }
  },
  regularity: {
    name: "Bedtime regularity",
    group: "Sleep",
    about: "How steady your bedtime is",
    sizes: [[2, 1], [2, 2]],
    needs: () => ["regularity", "bedtime"],
    draw(b) {
      const value = b.d.now("regularity");
      heading(b, "Bedtime drift", metricById("regularity").icon, "14 nights");
      b.box.addSpacer();
      if (value === null) return void small(b.box, "Needs 7 nights");
      figure(b.box, `\xB1${Math.round(value)} min`, b.rows === 2 ? 26 : 20);
      if (b.rows === 1) return;
      small(b.box, `Around ${clockTime(average(b.d.before("bedtime", addDays(b.d.today, 1), 14)) ?? 0)}`, muted(), 10);
      b.box.addSpacer();
      lineChart(b.box, buckets(b.d, "bedtime", 14), b.hue, b.w, b.h - 64);
    }
  },
  // ----- Body -----
  recovery: {
    name: "Recovery",
    group: "Body",
    about: "HRV, resting heart rate and sleep in one score, made by fitget",
    sizes: [[2, 1], [2, 2]],
    needs: () => ["recovery", "hrv", "restingHr", "sleep"],
    draw(b) {
      const exact = b.d.now("recovery");
      const score = exact === null ? null : Math.round(exact);
      if (score === null) {
        heading(b, "Recovery", metricById("recovery").icon);
        b.box.addSpacer();
        return void small(b.box, b.d.before("recovery", b.d.today, 28).length ? "Waiting for last night" : "Needs a week of data");
      }
      const word = score >= 67 ? "Good to go" : score >= 45 ? "Steady day" : "Take it easy";
      if (b.rows === 1) {
        const line2 = row(b.box, 10);
        const inside2 = ring(line2, score / 100, b.h - 2, 6, b.color());
        text(inside2, `${score}`, Font.semiboldRoundedSystemFont(15));
        const side = column(line2);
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
    }
  },
  signals: {
    name: "Body signals",
    group: "Body",
    about: "Which vitals are outside your usual range today",
    sizes: [[2, 2], [4, 1], [4, 2]],
    needs: () => SIGNALS,
    draw(b) {
      const list = SIGNALS.map((id) => ({ id, value: b.d.now(id), z: unusual(b.d, id, b.d.dayOf(id)) }));
      const known = list.flatMap((s) => s.z === null ? [] : [{ ...s, z: s.z }]);
      const outside = known.filter((s) => Math.abs(s.z) > 1.5);
      const summary = !known.length ? "No data yet" : outside.length ? `${outside.length} outside usual` : "All in your usual range";
      if (b.cols === 2) {
        heading(b, "Body signals", "stethoscope");
        b.box.addSpacer(3);
        paragraph(b.box, summary, 13, ink(), 1);
      } else heading(b, "Body signals", "stethoscope", summary);
      b.box.addSpacer();
      const plot = (parent, { z }, width) => {
        drawing(parent, width, 10, b.hue, (pen) => {
          pen.block(0, 3, width, 4, 2, 0.15);
          pen.block(width * 0.25, 3, width * 0.5, 4, 2, 0.35);
          if (z !== null) pen.dot(clamp(width / 2 + z / 6 * width, 5, width - 5), 5, 5, 1);
        });
      };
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
        if (b.cols === 4) {
          small(line, format(s.id, s.value), ink(), 11);
          line.addSpacer(8);
        }
        plot(line, s, b.w * 0.42);
        if (s !== list[list.length - 1]) b.box.addSpacer();
      }
    }
  },
  weight: {
    name: "Weight trend",
    group: "Body",
    about: "Smoothed weight and how fast it's moving",
    sizes: [[2, 2], [4, 2]],
    options: { range: rangeOption(90, [30, 90, 365]) },
    needs: () => ["weight"],
    draw(b) {
      const days = b.d.days(b.o.range + 30);
      let smooth = null;
      const list = days.map((day) => {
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
      small(b.box, `${difference("weight", (latest - (known[0] ?? 0)) / b.o.range * 7)} a week`, muted(), 10);
      b.box.addSpacer();
      lineChart(b.box, list, b.hue, b.w, b.h - 64);
    }
  },
  // ----- Activity -----
  rings: {
    name: "Three rings",
    group: "Activity",
    about: "Three goals side by side",
    sizes: [[2, 1], [4, 1], [4, 2]],
    plain: true,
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
    }
  },
  load: {
    name: "Training load",
    group: "Activity",
    about: "This week's effort against your last month",
    sizes: [[2, 1], [2, 2]],
    needs: () => ["load", "zone"],
    draw(b) {
      const load2 = b.d.now("load");
      heading(b, "Training load", metricById("load").icon);
      b.box.addSpacer();
      if (load2 === null) return void small(b.box, "Needs 2 weeks of activity");
      const word = load2 > 1.3 ? "Building fast" : load2 < 0.8 ? "Easing off" : "Steady";
      if (b.rows === 1) {
        const line = b.box.addStack();
        line.bottomAlignContent();
        figure(line, format("load", load2), 20);
        line.addSpacer();
        return void small(line, word);
      }
      figure(b.box, format("load", load2), 26);
      small(b.box, `${word}. 1.00\xD7 is your month`, muted(), 10);
      b.box.addSpacer();
      barChart(b.box, buckets(b.d, "zone", 30), b.hue, b.w, b.h - 64);
    }
  },
  workouts: {
    name: "Recent workouts",
    group: "Activity",
    about: "What you did and for how long",
    sizes: [[2, 1], [2, 2], [4, 2]],
    needs: () => ["workout"],
    draw(b) {
      const list = b.d.days(60).reverse().flatMap((day) => (b.d.raw("exercise", day) ?? []).map((w) => ({ ...w, day })));
      const week = sum(b.d.days(7).map((day) => b.d.on("workout", day) ?? 0));
      heading(b, "Workouts", metricById("workout").icon, b.cols === 4 ? `${duration(week)} in 7 days` : `7 d ${duration(week)}`);
      if (!list.length) {
        b.box.addSpacer();
        return void small(b.box, "None in 60 days");
      }
      for (const { name, minutes, day } of list.slice(0, b.rows === 1 ? 1 : 3)) {
        b.box.addSpacer();
        const line = row(b.box);
        const words = column(line);
        small(words, name.charAt(0).toUpperCase() + name.slice(1), ink(), 12);
        small(words, day === b.d.today ? "Today" : `${dayName(day)} ${civil(day).day}`, muted(), 9);
        line.addSpacer();
        figure(line, duration(minutes), 14);
      }
    }
  },
  // ----- Food -----
  macros: {
    name: "Macros",
    group: "Food",
    about: "Calories and the protein, carb and fat split",
    sizes: [[2, 1], [2, 2], [4, 1]],
    options: { goal: { kind: "number", value: metricById("eaten").goal, unit: "kcal" } },
    needs: () => ["eaten"],
    draw(b) {
      const food = b.d.raw("nutrition-log", b.d.today);
      heading(b, "Food", metricById("eaten").icon, food ? `Goal ${plain(b.o.goal ?? 0)}` : null);
      b.box.addSpacer();
      if (!food) return void small(b.box, "No food logged");
      const parts = [["Protein", food.protein, 4, 1], ["Carbs", food.carbs, 4, 0.6], ["Fat", food.fat, 9, 0.3]].map(([name, grams, energy, alpha]) => ({ name, value: grams * energy, label: `${plain(grams)} g`, color: b.color(alpha) }));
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
    }
  },
  energy: {
    name: "Energy balance",
    group: "Food",
    about: "Eaten against burned, day by day",
    sizes: [[2, 1], [2, 2], [4, 2]],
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
          const tall = Math.max(2, Math.abs(value) / top * (plot / 2 - 2));
          pen.block(i * slot + slot * 0.18, value > 0 ? plot / 2 - 1 - tall : plot / 2 + 1, slot * 0.64, tall, 3, days[i] === b.d.today ? 1 : 0.45);
        });
      });
    }
  },
  proteinWeight: {
    name: "Protein by weight",
    group: "Food",
    about: "Grams of protein for each kilogram you weigh",
    sizes: [[2, 1]],
    needs: () => ["protein", "weight"],
    draw(b) {
      const weight = b.d.before("weight", addDays(b.d.today, 1), 90).pop() ?? null;
      const protein = b.d.mean("protein", 7);
      heading(b, "Protein", metricById("protein").icon, "7-day average");
      b.box.addSpacer();
      if (weight === null || protein === null) return void small(b.box, weight === null ? "Needs your weight" : "No food logged");
      figure(b.box, `${plain(protein / weight, 1)} g/kg`, 20);
    }
  },
  // ----- Extras -----
  updated: {
    name: "Refresh",
    group: "Overview",
    about: "When data was last fetched. Tap it to fetch again",
    sizes: [[1, 1], [2, 1]],
    plain: true,
    needs: () => [],
    draw(b) {
      b.box.addSpacer();
      refreshControl(b.box, b.d);
      b.box.addSpacer();
    }
  }
};
function blockById(id) {
  const found = BLOCKS[id];
  if (!found) throw new Error(`fitget has no block called "${id}".`);
  return found;
}
var TABLES = {
  Overview: ["sleep", "hrv", "restingHr", "steps", "eaten", "recovery", "zone", "burned", "weight"],
  Sleep: ["sleep", "deep", "rem", "efficiency", "debt", "bedtime", "wake", "awake", "regularity"],
  Body: ["recovery", "hrv", "restingHr", "breathing", "spo2", "skinTemp", "vo2max", "weight", "bodyFat"],
  Activity: ["steps", "zone", "active", "distance", "load", "workout", "burned", "floors", "sitting"],
  Food: ["eaten", "protein", "carbs", "fat", "balance", "fiber", "sugar", "water", "caffeine"]
};
var CHANGE_METRICS = ["sleep", "deep", "hrv", "restingHr", "steps", "zone", "eaten", "protein", "bedtime"];
var SIGNALS = ["hrv", "restingHr", "breathing", "skinTemp", "spo2"];
function optionsOf({ block, options = {} }) {
  const chosen = options;
  const values = Object.entries(blockById(block).options ?? {}).flatMap(([key, { value }]) => {
    const v = chosen[key] ?? value;
    return v === void 0 ? [] : [[key, v]];
  });
  return Object.fromEntries(options.color ? [...values, ["color", options.color]] : values);
}
function metricsOf(item2) {
  const block = blockById(item2.block);
  const o = optionsOf(item2);
  const picked = Object.entries(block.options ?? {}).filter(([, { kind }]) => kind === "metric").map(([key]) => o[key] ?? "").filter((id) => id !== "");
  return [...block.needs?.(o) ?? [], ...picked];
}
var typesFor = (design) => [...new Set(design.items.flatMap(metricsOf).flatMap((id) => metricById(id).needs))];
var BLOCK_HUES = { today: "violet", sleep: "violet", schedule: "violet", debt: "magenta", tonight: "violet", regularity: "violet", recovery: "green", signals: "aqua", weight: "aqua", load: "green", workouts: "green", macros: "orange", energy: "orange", proteinWeight: "orange", link: "blue" };
function hueOf(item2) {
  const o = optionsOf(item2);
  return o.color ?? BLOCK_HUES[item2.block] ?? (o.metric ? metricById(o.metric).hue : "violet");
}

// src/engine/designs.ts
var SIZES = { small: { cols: 2, rows: 2 }, medium: { cols: 4, rows: 2 }, large: { cols: 4, rows: 4 } };
var item = (block, x, y, w, h, options) => ({ block, x, y, w, h, ...options && { options } });
var DEFAULTS = {
  small: { name: "Today", size: "small", theme: "auto", items: [item("today", 0, 0, 2, 2)] },
  medium: { name: "Today", size: "medium", theme: "auto", items: [item("sleep", 0, 0, 2, 2), item("number", 2, 0, 2, 1, { metric: "hrv" }), item("macros", 2, 1, 2, 1)] },
  large: {
    name: "Today",
    size: "large",
    theme: "auto",
    items: [item("sleep", 0, 0, 4, 2), item("trend", 0, 2, 2, 1, { metric: "hrv" }), item("macros", 2, 2, 2, 1), item("trend", 0, 3, 2, 1, { metric: "restingHr" }), item("goal", 2, 3, 2, 1, { metric: "steps" })]
  }
};
function checkDesign(input) {
  if (typeof input !== "object" || input === null) throw new Error("This isn't a fitget design.");
  const design = input;
  const grid = SIZES[design.size];
  if (!grid || !Array.isArray(design.items) || typeof design.name !== "string") throw new Error("This isn't a fitget design.");
  const taken = /* @__PURE__ */ new Set();
  for (const it of design.items) {
    const block = BLOCKS[it.block];
    if (!block?.sizes.some(([w, h]) => w === it.w && h === it.h)) throw new Error("This design needs a newer fitget script. Copy the latest one from the designer.");
    for (const [key, option] of Object.entries(block.options ?? {})) {
      const value = it.options?.[key];
      if (value !== void 0 && (option.list ? !option.list.includes(value) : !(typeof value === "number" && Number.isFinite(value) && value > 0))) throw new Error("This design has a setting this fitget script doesn't know.");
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
var GAP = 8;
var PADDING = 14;
function widgetSize(size) {
  const { width, height } = Device.screenSize();
  const screen = Math.min(width, height);
  const [short, wide, tall] = screen >= 428 ? [170, 364, 382] : screen >= 390 ? [158, 338, 354] : screen >= 375 ? [155, 329, 345] : [141, 292, 311];
  return { small: [short, short], medium: [wide, short], large: [wide, tall] }[size];
}
var MAC_FRAMES = { small: [164, 164], medium: [344, 164], large: [344, 344] };
function areaSize(size, { w, h }, frame = widgetSize(size)) {
  const { cols, rows } = SIZES[size];
  const [width, height] = frame;
  const cell = (length, count2) => (length - 2 * PADDING - (count2 - 1) * GAP) / count2;
  return new Size(w * cell(width, cols) + (w - 1) * GAP, h * cell(height, rows) + (h - 1) * GAP);
}
function split(items, area) {
  const inside = items.filter((i) => i.x < area.x + area.w && i.x + i.w > area.x && i.y < area.y + area.h && i.y + i.h > area.y);
  if (!inside.length) return { area };
  const [only] = inside;
  if (inside.length === 1 && only?.w === area.w && only.h === area.h) return { area, item: only };
  for (const [axis, start, size] of [["rows", "y", "h"], ["columns", "x", "w"]]) {
    const cuts = [area[start]];
    for (let at = area[start] + 1; at < area[start] + area[size]; at++) if (!inside.some((i) => i[start] < at && i[start] + i[size] > at)) cuts.push(at);
    if (cuts.length === 1) continue;
    cuts.push(area[start] + area[size]);
    return { area, axis, parts: cuts.slice(0, -1).map((from2, n) => split(inside, { ...area, [start]: from2, [size]: (cuts[n + 1] ?? from2) - from2 })) };
  }
  throw new Error("Blocks in this design interlock. Move one of them.");
}
function drawDesign(design, d, frame = widgetSize(design.size)) {
  const theme = THEMES[design.theme] ?? AUTO_THEME;
  setMode(theme.mode);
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
  const place2 = (parent, node) => {
    const box = parent.addStack();
    box.size = areaSize(design.size, node.area, frame);
    if (node.item) {
      drawBlock(box, node.item, d);
      return;
    }
    if (!node.parts) return;
    if (node.axis === "rows") box.layoutVertically();
    node.parts.forEach((part, i) => {
      if (i) box.addSpacer(GAP);
      place2(box, part);
    });
  };
  place2(widget, split(design.items, { x: 0, y: 0, w: cols, h: rows }));
  return widget;
}
function drawBlock(box, it, d) {
  const block = blockById(it.block);
  const pad2 = block.plain ? 2 : it.w === 1 ? 8 : 10;
  const [vertical, horizontal] = [block.plain ? 1 : it.h === 1 ? 7 : 8, pad2];
  box.layoutVertically();
  box.setPadding(vertical, horizontal, vertical, horizontal);
  if (!block.plain) {
    box.backgroundColor = faint();
    box.cornerRadius = 14;
  }
  const name = hueOf(it);
  block.draw({
    box,
    d,
    o: optionsOf(it),
    cols: it.w,
    rows: it.h,
    hue: name,
    color: (alpha) => hue(name, alpha),
    w: box.size.width - 2 * horizontal,
    h: box.size.height - 2 * vertical
  });
}
var packDesign = ({ name, size, theme, items }) => [name, size, theme, items.map(({ block, x, y, w, h, options }) => options ? [block, x, y, w, h, options] : [block, x, y, w, h])];
var unpackDesign = ([name, size, theme, items]) => ({ name, size, theme, items: items.map(([block, x, y, w, h, options]) => ({ block, x, y, w, h, ...options && { options } })) });

// src/engine/editor.ts
var editor_exports = {};
__export(editor_exports, {
  NO_COLOR: () => NO_COLOR,
  OPTION_NAMES: () => OPTION_NAMES,
  TOPICS: () => TOPICS,
  addBlock: () => addBlock,
  clone: () => clone,
  commit: () => commit,
  copy: () => copy,
  duplicateBlock: () => duplicateBlock,
  findBlocks: () => findBlocks,
  fits: () => fits,
  moveBlock: () => moveBlock,
  plainText: () => plainText,
  redo: () => redo,
  removeBlock: () => removeBlock,
  resizeBlock: () => resizeBlock,
  resizeWidget: () => resizeWidget,
  room: () => room,
  setOption: () => setOption,
  sizeFor: () => sizeFor,
  startHistory: () => startHistory,
  undo: () => undo,
  valid: () => valid
});
var clone = (value) => JSON.parse(JSON.stringify(value));
var copy = (design) => clone(design);
var valid = (design) => {
  try {
    return checkDesign(clone(design));
  } catch {
    return null;
  }
};
var covers = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function fits(design, area, skip) {
  const { cols, rows } = SIZES[design.size];
  return area.x >= 0 && area.y >= 0 && area.x + area.w <= cols && area.y + area.h <= rows && !design.items.some((it, i) => i !== skip && covers(it, area));
}
function room(design, w, h, near = { x: 0, y: 0 }, skip) {
  const { cols, rows } = SIZES[design.size];
  const places = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (fits(design, { x, y, w, h }, skip)) places.push({ x, y });
  const away = (p) => Math.abs(p.x - near.x) + Math.abs(p.y - near.y);
  return places.sort((a, b) => away(a) - away(b))[0] ?? null;
}
var ORDER = ["small", "medium", "large"];
var title = (size) => size.charAt(0).toUpperCase() + size.slice(1);
var preferred = (block) => [...blockById(block).sizes].sort((a, b) => (a.join() === "2,2" ? -1 : 0) - (b.join() === "2,2" ? -1 : 0));
function spot(design, block, near) {
  const sizes = preferred(block);
  for (const [w, h] of sizes) {
    const blocked = near && !fits(design, { ...near, w, h }) && sizes.some(([a, b]) => fits(design, { ...near, w: a, h: b }));
    const place2 = blocked ? null : room(design, w, h, near ?? void 0);
    if (place2) return { ...place2, w, h };
  }
  return null;
}
function sizeFor(design, block) {
  return ORDER.slice(ORDER.indexOf(design.size)).find((size) => spot({ ...design, size }, block, null)) ?? null;
}
function addBlock(design, block, near, options) {
  const size = sizeFor(design, block);
  const place2 = size && spot({ ...design, size }, block, near);
  if (!place2) return { message: "This widget is full. Remove or shrink a block to make room." };
  const next = { ...copy(design), size };
  next.items.push({ block, ...place2, ...options && { options } });
  return {
    design: next,
    selected: next.items.length - 1,
    ...size !== design.size && { message: `${blockById(block).name} needs more room, so your widget is now ${title(size)}.` }
  };
}
function removeBlock(design, index) {
  const next = copy(design);
  next.items.splice(index, 1);
  return { design: next, selected: null };
}
function moveBlock(design, index, x, y) {
  const next = copy(design);
  const it = next.items[index];
  if (!it) return { message: "That block is gone." };
  const other = next.items.find((o, i) => i !== index && o.x === x && o.y === y && o.w === it.w && o.h === it.h);
  if (other) {
    [other.x, other.y, it.x, it.y] = [it.x, it.y, x, y];
    return { design: next, selected: index };
  }
  if (fits(next, { ...it, x, y }, index)) {
    Object.assign(it, { x, y });
    return { design: next, selected: index };
  }
  return { message: "That spot is taken." };
}
function resizeBlock(design, index, w, h) {
  const it = design.items[index];
  if (!it) return { message: "That block is gone." };
  const place2 = room(design, w, h, it, index);
  if (!place2) return { message: "No room for that size." };
  const next = copy(design);
  Object.assign(next.items[index] ?? {}, place2, { w, h });
  return { design: next, selected: index };
}
function duplicateBlock(design, index) {
  const it = design.items[index];
  if (!it) return { message: "That block is gone." };
  const place2 = room(design, it.w, it.h, it);
  if (!place2) return { message: "No room for a copy." };
  const next = copy(design);
  next.items.push({ ...clone(it), ...place2 });
  return { design: next, selected: next.items.length - 1 };
}
function resizeWidget(design, size) {
  const next = { ...copy(design), size, items: [] };
  let lost = 0;
  for (const it of clone(design.items).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const smaller = blockById(it.block).sizes.filter(([w, h]) => w <= it.w && h <= it.h).sort((a, b) => b[0] * b[1] - a[0] * a[1]);
    let found = null;
    for (const [w, h] of smaller) {
      const place2 = room(next, w, h, it);
      if (place2) {
        found = { ...place2, w, h };
        break;
      }
    }
    if (found) next.items.push({ ...it, ...found });
    else lost++;
  }
  return {
    design: next,
    selected: null,
    ...lost && { message: `Removed ${lost} ${lost === 1 ? "block that doesn't" : "blocks that don't"} fit in a ${size} widget.` }
  };
}
function setOption(design, index, key, value, standard) {
  const next = copy(design);
  const it = next.items[index];
  if (!it) return { message: "That block is gone." };
  const drop = value === void 0 || value === standard;
  const options = Object.fromEntries(Object.entries({ ...it.options, [key]: value }).filter(([k]) => !(drop && k === key) && !(key === "metric" && k === "goal")));
  if (Object.keys(options).length) it.options = options;
  else delete it.options;
  return { design: next, selected: index };
}
var startHistory = (design) => ({ past: [], present: design, future: [] });
function commit(history, design) {
  if (JSON.stringify(design) === JSON.stringify(history.present)) return history;
  return { past: [...history.past.slice(-99), history.present], present: design, future: [] };
}
function undo(history) {
  const previous = history.past[history.past.length - 1];
  return previous ? { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] } : history;
}
function redo(history) {
  const [next, ...rest] = history.future;
  return next ? { past: [...history.past, history.present], present: next, future: rest } : history;
}
var OPTION_NAMES = { metric: "Shows", second: "Second", third: "Third", other: "Against", when: "Compare", range: "Period", goal: "Daily goal", set: "Metrics" };
var NO_COLOR = /* @__PURE__ */ new Set(["rings", "table", "changes", "updated"]);
var plainText = (text2) => text2.normalize("NFKD").toLowerCase();
var TOPICS = ["All", "Overview", "Sleep", "Body", "Activity", "Food", "Charts"];
function findBlocks(topic, query = "") {
  const words = plainText(query.trim());
  const about = topic === "Overview" || topic === "Charts" ? void 0 : TABLES[topic];
  const found = Object.entries(BLOCKS).flatMap(([id, block]) => {
    const metric = block.group === "Charts" ? block.options?.metric : void 0;
    const list = metric?.kind === "metric" ? metric.list : [];
    const own = topic === "All" || block.group === topic;
    const allowed = own ? list : list.filter((m) => about?.includes(m));
    if (!own && !allowed.length) return [];
    const standard = String(metric?.value ?? "");
    const first = own || allowed.includes(standard) ? standard : about?.find((m) => allowed.includes(m)) ?? standard;
    const named = !words || plainText(`${block.name} ${block.about} ${block.group}`).includes(words);
    const match = words ? allowed.find((m) => plainText(METRICS[m]?.name ?? "").includes(words)) : void 0;
    if (!named && !match) return [];
    const shows = match ?? first;
    const [w, h] = preferred(id)[0] ?? [1, 1];
    return [{ block: id, group: block.group, w, h, ...shows !== standard && { options: { metric: shows } } }];
  });
  return about ? [...found.filter((f) => f.group === topic), ...found.filter((f) => f.group !== topic)] : found;
}

// src/engine/history.ts
var YEAR = 365;
var files = {
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- JSON.parse can't check the shape; the caller names what it wrote
  read(name) {
    const text2 = host().storage.read(name);
    return text2 === null ? null : JSON.parse(text2);
  },
  write(name, value) {
    host().storage.write(name, JSON.stringify(value));
  }
};
var cloud = {
  async read(name) {
    const text2 = await host().inbox.read(name);
    return text2 === null ? null : JSON.parse(text2);
  },
  remove(name) {
    host().inbox.remove(name);
  }
};
async function adoptLogin() {
  const login = await cloud.read("login").catch(() => null);
  if (!login) return;
  save(LOGIN, login);
  cloud.remove("login");
}
async function syncType(type, { maxAge, back }, headers) {
  const saved = files.read(type);
  const day = today();
  const wanted = addDays(day, -back);
  const enough = saved !== null && saved.since <= wanted;
  if (enough && now() - saved.fetchedAt < maxAge) return saved;
  const start = enough ? later(saved.since, addDays(localDay(new Date(saved.fetchedAt)), -7)) : wanted;
  const fresh = await fetchDays(type, start, addDays(day, 1), await headers());
  const kept = Object.entries(saved?.days ?? {}).filter(([day2]) => day2 < start);
  const history = { since: enough ? saved.since : wanted, fetchedAt: now(), days: { ...Object.fromEntries(kept), ...fresh } };
  files.write(type, history);
  return history;
}
async function loadHistory(types, { maxAge, inWidget }) {
  let token;
  const headers = async () => ({ Authorization: `Bearer ${await (token ??= accessToken())}`, "Content-Type": "application/json" });
  const history = {};
  const problems = [];
  const queue = [...types];
  const store = (type, value) => {
    history[type] = value;
  };
  await Promise.all([1, 2, 3].map(async () => {
    for (let type = queue.shift(); type !== void 0; type = queue.shift()) {
      const saved = files.read(type);
      const back = inWidget ? saved ? Math.round((Date.parse(today()) - Date.parse(saved.since)) / DAY) : 28 : YEAR;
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

// src/engine/presets.ts
var place = (block, x, y, w, h, options) => ({ block, x, y, w, h, ...options && { options } });
var preset = (size) => (name, theme, ...items) => ({ name, size, theme, items });
var [small2, medium, large] = [preset("small"), preset("medium"), preset("large")];
var PRESETS = [
  // ----- Small: one thing at a glance -----
  small2("Pocket", "auto", place("today", 0, 0, 2, 2)),
  small2("Last night", "night", place("sleep", 0, 0, 2, 2)),
  small2("Recovery", "black", place("recovery", 0, 0, 2, 2)),
  small2("Step goal", "auto", place("goal", 0, 0, 2, 2, { metric: "steps" })),
  small2("Four numbers", "auto", place("number", 0, 0, 1, 1, { metric: "sleep" }), place("number", 1, 0, 1, 1, { metric: "hrv" }), place("number", 0, 1, 1, 1, { metric: "restingHr" }), place("number", 1, 1, 1, 1, { metric: "steps" })),
  small2("Four goals", "black", place("goal", 0, 0, 1, 1, { metric: "steps" }), place("goal", 1, 0, 1, 1, { metric: "zone" }), place("goal", 0, 1, 1, 1, { metric: "sleep" }), place("goal", 1, 1, 1, 1, { metric: "water" })),
  small2("Bedtime", "night", place("tonight", 0, 0, 2, 1), place("debt", 0, 1, 2, 1)),
  small2("Balance", "sky", place("debt", 0, 0, 2, 1), place("goal", 0, 1, 1, 1, { metric: "steps" }), place("goal", 1, 1, 1, 1, { metric: "protein" })),
  small2("Heart", "plum", place("trend", 0, 0, 2, 1, { metric: "restingHr" }), place("trend", 0, 1, 2, 1, { metric: "hrv" })),
  small2("Step week", "auto", place("bars", 0, 0, 2, 2, { metric: "steps" })),
  small2("Calories", "sand", place("macros", 0, 0, 2, 2)),
  small2("Water", "sky", place("goal", 0, 0, 2, 2, { metric: "water" })),
  small2("On a streak", "forest", place("streak", 0, 0, 2, 1, { metric: "steps" }), place("rings", 0, 1, 2, 1, { metric: "steps", second: "zone", third: "activeKcal" })),
  small2("Weigh-in", "auto", place("weight", 0, 0, 2, 2)),
  // ----- Medium: one topic, or two side by side -----
  medium("Glance", "auto", place("sleep", 0, 0, 2, 2), place("number", 2, 0, 2, 1, { metric: "hrv" }), place("macros", 2, 1, 2, 1)),
  medium("Sleep week", "night", place("sleep", 0, 0, 4, 2)),
  medium("Ready today", "black", place("recovery", 0, 0, 2, 2), place("signals", 2, 0, 2, 2)),
  medium("Three rings", "black", place("rings", 0, 0, 4, 2)),
  medium("Move", "forest", place("goal", 0, 0, 2, 2, { metric: "steps" }), place("load", 2, 0, 2, 1), place("workouts", 2, 1, 2, 1)),
  medium(
    "Eight numbers",
    "auto",
    ...["sleep", "hrv", "restingHr", "recovery"].map((metric, x) => place("number", x, 0, 1, 1, { metric })),
    ...["steps", "zone", "eaten", "water"].map((metric, x) => place("goal", x, 1, 1, 1, { metric }))
  ),
  medium("Food today", "sand", place("macros", 0, 0, 2, 2), place("goal", 2, 0, 2, 1, { metric: "protein" }), place("goal", 2, 1, 2, 1, { metric: "water" })),
  medium("In and out", "sand", place("energy", 0, 0, 4, 2)),
  medium("Wind down", "night", place("schedule", 0, 0, 2, 2), place("tonight", 2, 0, 2, 1), place("regularity", 2, 1, 2, 1)),
  medium("Heart lines", "plum", place("trend", 0, 0, 2, 2, { metric: "restingHr" }), place("trend", 2, 0, 2, 2, { metric: "hrv" })),
  medium("Year of steps", "auto", place("calendar", 0, 0, 4, 2, { metric: "steps" })),
  medium("The big table", "auto", place("table", 0, 0, 4, 2, { set: "Overview" })),
  medium("What changed", "sky", place("changes", 0, 0, 2, 2), place("link", 2, 0, 2, 2, { metric: "steps", other: "sleep" })),
  medium("Weight trend", "auto", place("weight", 0, 0, 4, 2)),
  // ----- Large: the whole picture -----
  large(
    "Morning check",
    "auto",
    place("recovery", 0, 0, 2, 2),
    place("signals", 2, 0, 2, 2),
    place("sleep", 0, 2, 2, 2),
    place("tonight", 2, 2, 2, 1),
    place("debt", 2, 3, 2, 1)
  ),
  large("Sleep lab", "night", place("sleep", 0, 0, 4, 2), place("schedule", 0, 2, 2, 2), place("debt", 2, 2, 2, 1), place("regularity", 2, 3, 2, 1)),
  large(
    "Long view",
    "auto",
    place("table", 0, 0, 4, 2, { set: "Overview" }),
    place("bars", 0, 2, 2, 2, { metric: "steps", range: 365 }),
    place("trend", 2, 2, 2, 2, { metric: "hrv", range: 365 })
  ),
  large(
    "Fuel",
    "sand",
    place("macros", 0, 0, 2, 2),
    place("energy", 2, 0, 2, 2),
    place("weight", 0, 2, 2, 2),
    place("proteinWeight", 2, 2, 2, 1),
    place("goal", 2, 3, 2, 1, { metric: "water" })
  ),
  large(
    "Training",
    "forest",
    place("rings", 0, 0, 4, 1, { metric: "steps", second: "zone", third: "activeKcal" }),
    place("load", 0, 1, 2, 2),
    place("workouts", 2, 1, 2, 2),
    place("calendar", 0, 3, 4, 1, { metric: "zone" })
  ),
  large(
    "Patterns",
    "plum",
    place("link", 0, 0, 2, 2, { metric: "steps", other: "sleep" }),
    place("link", 2, 0, 2, 2, { metric: "sleep", other: "hrv", when: "Same day" }),
    place("changes", 0, 2, 2, 2),
    place("weekdays", 2, 2, 2, 2, { metric: "sleep" })
  )
];

// src/engine/api.ts
var api = {
  METRICS,
  BLOCKS,
  SIZES,
  THEMES,
  HUES,
  TYPES,
  DEFAULTS,
  PRESETS,
  HealthData,
  GAP,
  PADDING,
  MAC_FRAMES,
  addDays,
  localDay,
  today,
  split,
  checkDesign,
  drawDesign,
  drawBlock,
  areaSize,
  widgetSize,
  packDesign,
  unpackDesign,
  optionsOf,
  hueOf,
  typesFor,
  format,
  rangeName,
  shortName,
  setHost,
  loadHistory,
  signIn,
  signedIn,
  checkClient,
  SCOPES,
  editor: editor_exports
};

// src/engine/lock.ts
var LOCK_METRICS = ["sleep", "hrv", "eaten"];
var LOCK = {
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
    const centered = (draw) => {
      const line = widget.addStack();
      line.addSpacer();
      draw(line);
      line.addSpacer();
    };
    centered((line) => {
      icon(line, metricById("sleep").icon, 11, Color.white());
    });
    centered((line) => text(line, sleep === null ? "\u2013" : `${Math.floor(sleep / 60)}:${pad(sleep % 60)}`, Font.semiboldRoundedSystemFont(17), Color.white()));
  },
  accessoryInline(widget, d) {
    widget.addImage(SFSymbol.named(metricById("sleep").icon).image);
    widget.addText(`${format("sleep", d.now("sleep"))} \xB7 ${format("hrv", d.now("hrv"))}`);
  }
};

// src/scriptable/app.ts
function messageWidget(symbol, message) {
  setMode("auto");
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
var sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
var sameDesign = (a, b) => a.size === b.size && sameName(a.name, b.name);
async function savedDesigns() {
  const sent = (await cloud.read("designs").catch(() => null) ?? []).flatMap((design) => {
    try {
      return [checkDesign(design)];
    } catch {
      return [];
    }
  });
  const here = files.read("designs") ?? [];
  return [...here.filter((design) => !sent.some((other) => sameDesign(design, other))), ...sent];
}
function readParameter(parameter, designs) {
  const text2 = (parameter ?? "").trim();
  const rest = /^(.*?)(?:^|[\s,]+)mac$/i.exec(text2)?.[1];
  return rest === void 0 || designs.some((design) => sameName(design.name, text2)) ? { name: text2, mac: false } : { name: rest, mac: true };
}
function chooseDesign(designs, family, name = "") {
  const fits2 = designs.filter((design) => design.size === family);
  if (name) {
    const named = fits2.find((design) => sameName(design.name, name));
    if (!named) throw new Error(`No ${family} design named "${name}"`);
    return named;
  }
  return fits2[fits2.length - 1] ?? DEFAULTS[family] ?? DEFAULTS.large;
}
async function runInWidget() {
  const family = config.widgetFamily ?? "large";
  const maxAge = args.widgetAction?.id === "refresh" ? 0 : 5 * MINUTE;
  let widget;
  try {
    const lock = LOCK[family];
    await adoptLogin();
    if (lock) {
      const { history } = await loadHistory([...new Set(LOCK_METRICS.flatMap((id) => metricById(id).needs))], { maxAge, inWidget: true });
      lock(widget = new ListWidget(), new HealthData(history));
    } else {
      const designs = await savedDesigns();
      const { name, mac } = readParameter(args.widgetParameter, designs);
      const design = chooseDesign(designs, family, name);
      const { history } = await loadHistory(typesFor(design), { maxAge, inWidget: true });
      widget = drawDesign(design, new HealthData(history), mac ? MAC_FRAMES[design.size] : void 0);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    widget = error instanceof SignedOut ? messageWidget("person.crop.circle.badge.exclamationmark", "Sign in again from your Mac") : message.includes("design") ? messageWidget("questionmark.square.dashed", message) : messageWidget("wifi.slash", "Can't reach Google Health");
  }
  widget.url = `${URLScheme.forRunningScript()}?show=today`;
  widget.refreshAfterDate = new Date(Date.now() + 30 * MINUTE);
  Script.setWidget(widget);
}
function ask(heading2, message, actions = []) {
  const alert = new Alert();
  alert.title = heading2;
  alert.message = message;
  actions.forEach((action) => {
    alert.addAction(action);
  });
  alert.addCancelAction("Close");
  return alert.presentAlert();
}
function parseLink(link) {
  const query = /^scriptable:\/\/\/run\/[^?]+\?(.+)$/.exec((link ?? "").trim())?.[1];
  return query ? Object.fromEntries(query.split("&").map((pair) => pair.split("=").map(decodeURIComponent))) : {};
}
function readDesign(encoded) {
  const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
  let design;
  try {
    design = unpackDesign(JSON.parse(Data.fromBase64String(base64 + "=".repeat((4 - base64.length % 4) % 4)).toRawString()));
  } catch {
    throw new Error("The design link is incomplete. Copy or scan it again.");
  }
  return checkDesign(design);
}
async function showDesign(design) {
  const { history, problems } = await loadHistory(typesFor(design), { maxAge: MINUTE, inWidget: false });
  if (problems.length) await ask("Some data is missing", problems.join("\n"));
  const widget = drawDesign(design, new HealthData(history));
  await { small: () => widget.presentSmall(), medium: () => widget.presentMedium(), large: () => widget.presentLarge() }[design.size]();
}
async function copyHistory() {
  const { history, problems } = await loadHistory(Object.keys(TYPES), { maxAge: 60 * MINUTE, inWidget: false });
  Pasteboard.copy(JSON.stringify({ fitgetHistory: 1, history }));
  await ask("Your data is copied", `Paste it into the designer on your Mac. It's your health data, so don't paste it anywhere else.${problems.length ? `

Not available:
${problems.join("\n")}` : ""}`);
}
async function runInApp() {
  await adoptLogin();
  let link = args.queryParameters ?? {};
  if (!link.code && !link.design && !signedIn()) {
    const choice = await ask("Sign in to fitget", "On your Mac, run npm start in the fitget folder and choose Sign in with Google. If it showed you a QR code, scan it or copy its link and paste it here.", ["Paste link"]);
    if (choice === -1) return;
    link = parseLink(Pasteboard.paste());
    if (!link.code && !link.design) {
      await ask("No sign-in link found", "Copy the link from the page on your Mac and try again.");
      return;
    }
  }
  if (link.code) {
    try {
      await signIn(link);
    } catch (error) {
      await ask("Sign-in didn't work", error instanceof SignedOut ? "The QR code works once and expires quickly. Sign in again on your Mac for a new one." : error instanceof Error ? error.message : String(error));
      return;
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
      { label: "Copy my data for the designer", run: copyHistory }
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
async function addDesign(encoded) {
  const design = readDesign(encoded);
  const others = (files.read("designs") ?? []).filter((saved) => !sameDesign(saved, design));
  files.write("designs", [...others, design]);
  const ready = signedIn();
  await ask(`"${design.name}" is saved`, `Add a ${design.size} Scriptable widget and set its Script to fitget. It shows your newest ${design.size} design.${ready ? "" : "\n\nfitget isn't signed in to Google yet. On your Mac, run npm start in the fitget folder and choose Sign in with Google."}`);
  if (ready) await showDesign(design);
}

// src/scriptable/host.ts
var local = () => FileManager.local();
function localPath(name) {
  const manager = local();
  const folder = manager.joinPath(manager.documentsDirectory(), "fitget");
  if (!manager.fileExists(folder)) manager.createDirectory(folder, true);
  return manager.joinPath(folder, `${name}.json`);
}
function cloudPath(name) {
  let manager;
  try {
    manager = FileManager.iCloud();
  } catch {
    return null;
  }
  return manager.joinPath(manager.joinPath(manager.documentsDirectory(), "fitget"), `${name}.json`);
}
function scriptableHost() {
  return {
    async fetch({ url, method, headers, body, timeout }) {
      const request = new Request(url);
      request.method = method;
      request.headers = headers;
      request.timeoutInterval = timeout;
      if (body) request.body = body;
      const json = await request.loadJSON();
      return { status: request.response.statusCode, json };
    },
    storage: {
      read(name) {
        const path = localPath(name);
        return local().fileExists(path) ? local().readString(path) : null;
      },
      write(name, text2) {
        local().writeString(localPath(name), text2);
      }
    },
    inbox: {
      async read(name) {
        const path = cloudPath(name);
        if (!path || !FileManager.iCloud().fileExists(path)) return null;
        await FileManager.iCloud().downloadFileFromiCloud(path);
        return FileManager.iCloud().readString(path);
      },
      remove(name) {
        const path = cloudPath(name);
        if (path) FileManager.iCloud().remove(path);
      }
    },
    secrets: {
      get: (key) => Keychain.contains(key) ? Keychain.get(key) : null,
      set: (key, value) => {
        Keychain.set(key, value);
      }
    },
    now: () => Date.now()
  };
}

// src/main.ts
setHost(scriptableHost());
if (typeof fitgetHost === "function") {
  fitgetHost(api);
} else {
  try {
    await (config.runsInWidget ? runInWidget() : runInApp());
  } catch (error) {
    if (config.runsInWidget) throw error;
    await ask("Something went wrong", error instanceof SignedOut ? `${error.message} On your Mac, run npm start in the fitget folder and choose Sign in with Google.` : error instanceof Error ? error.message : String(error));
  }
  Script.complete();
}
