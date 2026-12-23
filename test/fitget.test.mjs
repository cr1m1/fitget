import assert from "node:assert/strict";
import { test } from "vitest";
import { encode, engine, google, login, night, run, sampleHistory, texts } from "./run.mjs";

const api = await engine();
const { BLOCKS, SIZES, TYPES, HealthData, addDays, localDay, split, checkDesign, drawDesign } = api;
const today = localDay(new Date());
const sample = sampleHistory(today);
const shown = (out) => texts(out.widget).join(" ");
const offline = async () => { throw new Error("offline"); };
const stored = (history) => Object.fromEntries(Object.entries(history).map(([type, value]) => [`/docs/fitget/${type}.json`, JSON.stringify(value)]));
const data = (types) => new HealthData(Object.fromEntries(Object.entries(types).map(([type, days]) => [type, { since: addDays(today, -400), fetchedAt: Date.now(), days }])), today);
const last = (values) => Object.fromEntries(values.map((v, i) => [addDays(today, i - values.length + 1), v]));
const one = (block, w, h, options) => ({ name: "t", size: w <= 2 && h <= 2 ? "small" : h <= 2 ? "medium" : "large", theme: "auto", items: [{ block, x: 0, y: 0, w, h, options }] });
const GARBAGE = /NaN|undefined|null|Infinity|Invalid/;

// ---------- Every block ----------

for (const [id, block] of Object.entries(BLOCKS)) {
  test(`${id} draws at every size with a year of data, one day, and none`, () => {
    const oneDay = Object.fromEntries(Object.entries(sample).map(([type, h]) => [type, { ...h, days: h.days[today] ? { [today]: h.days[today] } : {} }]));
    for (const history of [sample, oneDay, {}]) {
      const d = new HealthData(history, today);
      for (const [w, h] of block.sizes) {
        const choices = Object.entries(block.options ?? {}).filter(([, o]) => o.list);
        const options = [{}, ...choices.flatMap(([key, o]) => o.list.map((value) => ({ [key]: value })))];
        for (const o of options) {
          const text = texts(drawDesign(checkDesign(one(id, w, h, o)), d)).join(" ");
          assert.doesNotMatch(text, GARBAGE, `${w}x${h} ${JSON.stringify(o)}`);
        }
      }
    }
  });
}

// ---------- Worked-out numbers ----------

test("sleep debt is the shortfall against 8 hours over 14 nights", () => {
  const nights = Array.from({ length: 14 }, (_, i) => ({ asleep: i % 2 ? 450 : 420, awake: 20, start: -30, end: 420 }));
  assert.equal(data({ sleep: last(nights) }).now("debt"), 7 * 30 + 7 * 60);
  assert.equal(data({ sleep: last(nights.slice(0, 6)) }).now("debt"), null);
});

test("training load is this week against the month, without today", () => {
  const d = data({ "active-zone-minutes": last([...Array(21).fill(20), ...Array(7).fill(40), 999]) });
  assert.equal(d.now("load"), 40 / 25);
});

test("recovery rises with HRV and falls with resting heart rate", () => {
  const score = (hrv, heart) => data({
    sleep: last([...Array(28).fill({ asleep: 480, awake: 20, start: 0, end: 500 }), { asleep: 480, awake: 20, start: 0, end: 500 }]),
    "daily-heart-rate-variability": last([...Array.from({ length: 28 }, (_, i) => 40 + (i % 5)), hrv]),
    "daily-resting-heart-rate": last([...Array.from({ length: 28 }, (_, i) => 60 + (i % 3)), heart]),
  }).now("recovery");
  assert.ok(score(50, 58) > score(42, 61));
  assert.ok(score(42, 61) > score(34, 66));
  for (const s of [score(500, 20), score(1, 200)]) assert.ok(s >= 0 && s <= 100);
});

test("a goal streak counts finished days, and today can only add to it", () => {
  const streak = (values) => texts(drawDesign(one("streak", 2, 1, { metric: "steps", goal: 8000 }), data({ steps: last(values) }))).join(" ");
  assert.match(streak([100, 9000, 9000, 300]), /2 days/);
  assert.match(streak([100, 9000, 9000, 9000]), /3 days/);
  assert.match(streak([9000, 100, 9000]), /1 day(?!s)/);
});

test("a connection compares the day after high days with the day after low days", () => {
  // Steps alternate, and sleep the next night is 60 minutes longer after a high day.
  const steps = Array.from({ length: 41 }, (_, i) => (i % 2 ? 10000 : 4000));
  const sleep = Array.from({ length: 41 }, (_, i) => ({ asleep: i % 2 ? 400 : 460, awake: 10, start: 0, end: 480 }));
  const text = texts(drawDesign(one("link", 4, 1, { metric: "steps", other: "sleep", when: "Next day", range: 30 }), data({ steps: last(steps), sleep: last(sleep) }))).join(" ");
  assert.match(text, /\+1h 0m sleep after days with 10,000 or more/);
});

test("weekly averages leave out today for things that are still adding up", () => {
  assert.equal(data({ steps: last([7000, 7000, 7000, 7000, 7000, 7000, 7000, 5]) }).mean("steps", 7), 7000);
});

// ---------- Layout ----------

test("every way to fill a widget with blocks can be laid out", () => {
  const sizes = [...new Set(Object.values(BLOCKS).flatMap((b) => b.sizes.map(String)))].map((s) => s.split(",").map(Number));
  let checked = 0;
  const fill = (cols, rows, items, taken) => {
    const free = [...Array(cols * rows).keys()].find((c) => !taken.has(c));
    if (free === undefined) { split(items, { x: 0, y: 0, w: cols, h: rows }); checked++; return; }
    const [x, y] = [free % cols, Math.floor(free / cols)];
    for (const [w, h] of sizes) {
      if (x + w > cols || y + h > rows) continue;
      const cells = Array.from({ length: w * h }, (_, i) => (y + Math.floor(i / w)) * cols + x + (i % w));
      if (cells.some((c) => taken.has(c))) continue;
      fill(cols, rows, [...items, { x, y, w, h }], new Set([...taken, ...cells]));
    }
  };
  for (const { cols, rows } of Object.values(SIZES)) fill(cols, rows, [], new Set());
  assert.ok(checked > 1000, `${checked} layouts`);
});

test("designs that overlap, spill over or use unknown blocks are refused with a reason", () => {
  const design = (...items) => ({ name: "x", size: "medium", theme: "auto", items });
  const at = (x, y, w = 2, h = 1, block = "number") => ({ block, x, y, w, h });
  assert.throws(() => checkDesign(design(at(0, 0), at(1, 0))), /overlap/);
  assert.throws(() => checkDesign(design(at(3, 0))), /don't fit/);
  assert.throws(() => checkDesign(design(at(0, 0, 2, 1, "future"))), /newer fitget script/);
  assert.throws(() => checkDesign(design({ ...at(0, 0), options: { metric: "nope" } })), /setting/);
  assert.throws(() => checkDesign({ items: 4 }), /isn't a fitget design/);
});

// ---------- Fetching ----------

test("the app fetches a year of every type and reads back what Google sent", async () => {
  const out = await run({ store: login(), answers: ["Copy my data for the designer"], respond: google(sample) });
  const { history } = JSON.parse(out.clipboard);
  assert.deepEqual(Object.keys(history).sort(), Object.keys(TYPES).sort());
  for (const type of Object.keys(TYPES)) {
    const expected = Object.entries(sample[type].days).filter(([day]) => day >= addDays(today, -365));
    assert.equal(Object.keys(history[type].days).length, expected.length, type);
    for (const [day, value] of expected) {
      const got = history[type].days[day];
      if (typeof value === "number") assert.ok(Math.abs(got - value) < 0.01, `${type} ${day}: ${got} not ${value}`);
      else for (const [key, v] of Object.entries(value)) typeof v === "number" ? assert.ok(Math.abs(got[key] - v) < 0.01, `${type}.${key}`) : assert.deepEqual(got[key], v);
    }
  }
  assert.match(out.alerts.at(-1).message, /health data/);
});

test("after the first fetch, a widget asks only for recent days and keeps the year", async () => {
  const { files } = await run({ store: login(), answers: ["Copy my data for the designer"], respond: google(sample) });
  const fetchedAt = Date.now() - 3600_000; // yesterday, when the test runs just after midnight
  for (const path of Object.keys(files)) files[path] = JSON.stringify({ ...JSON.parse(files[path]), fetchedAt });
  const out = await run({ family: "medium", store: login(), files, respond: google(sample) });
  assert.equal(out.requests.length, 3);
  assert.ok(Object.keys(JSON.parse(files["/docs/fitget/sleep.json"]).days).length > 360);
  assert.ok(decodeURIComponent(out.requests.find((r) => r.url.includes("sleep")).url).includes(`>= "${addDays(localDay(new Date(fetchedAt)), -7)}"`));
});

test("a nap counts, and bedtime comes from the long sleep", async () => {
  const main = { asleep: 357, awake: 15, deep: 70, rem: 82, light: 205, start: -10, end: 400 };
  const nap = { asleep: 85, awake: 5, deep: 18, rem: 22, light: 45, start: 800, end: 890 };
  const files = {};
  const out = await run({ family: "small", store: login(), files, respond: async (url) => [200, url.includes("/sleep/") ? { dataPoints: [night(today, main), night(today, nap)] } : {}] });
  assert.match(shown(out), /7 h 22 m/);
  assert.equal(JSON.parse(files["/docs/fitget/sleep.json"]).days[today].start, -10);
});

test("one failing type doesn't blank the widget", async () => {
  const respond = async (url, request) => (url.includes("variability") ? [403, { error: { message: "no access" } }] : google(sample)(url, request));
  const out = await run({ family: "small", store: login(), respond });
  assert.match(shown(out), /No HRV yet/);
  assert.match(shown(out), /kcal/);
});

test("offline keeps the last numbers, and says so when there are none", async () => {
  const old = Object.fromEntries(Object.entries(sample).map(([type, h]) => [type, { ...h, fetchedAt: Date.now() - 3600_000 }]));
  assert.match(shown(await run({ family: "small", store: login(), files: stored(old), respond: offline })), /ms/);
  assert.match(shown(await run({ family: "small", store: login(), respond: offline })), /Can't reach Google Health/);
});

test("an expired access token is renewed once and the new login is kept", async () => {
  const out = await run({ family: "medium", store: login(-1), respond: google(sample) });
  assert.equal(out.requests.filter((r) => r.url.includes("oauth2")).length, 1);
  assert.ok(out.requests.slice(1).every((r) => r.headers.Authorization === "Bearer access-2"));
  assert.equal(JSON.parse(out.store["fitget.login"]).refreshToken, "refresh-2");
});

test("a revoked login asks for sign-in even when old numbers exist", async () => {
  const old = Object.fromEntries(Object.entries(sample).map(([type, h]) => [type, { ...h, fetchedAt: 0 }]));
  const out = await run({ family: "small", store: login(-1), files: stored(old), respond: async () => [400, { error: "invalid_grant" }] });
  assert.match(shown(out), /Sign in again/);
});

test("widgets share a recent fetch, and tapping refresh gets a new one", async () => {
  const files = stored(sample);
  assert.equal((await run({ family: "medium", store: login(), files, respond: google(sample) })).requests.length, 0);
  assert.equal((await run({ family: "medium", action: "refresh", store: login(), files, respond: google(sample) })).requests.length, 3);
});

// ---------- Using designs on the phone ----------

const mine = { name: "Évening", size: "medium", theme: "night", items: [{ block: "table", x: 0, y: 0, w: 4, h: 2, options: { set: "Sleep" } }] };

test("scanning a design saves it, and widgets find it by name or by size", async () => {
  const files = stored(sample);
  const added = await run({ store: login(), files, query: { design: encode(mine) }, respond: google(sample) });
  assert.equal(added.presented, "medium");
  const byName = await run({ family: "medium", parameter: "évening", store: login(), files, respond: google(sample) });
  const bySize = await run({ family: "medium", store: login(), files, respond: google(sample) });
  for (const out of [byName, bySize]) assert.match(shown(out), /Sleep Today 7 d 30 d 1 y/);
  assert.doesNotMatch(shown(await run({ family: "small", store: login(), files, respond: google(sample) })), /1 y/);
});

test("scanning the same name again replaces the design", async () => {
  const files = stored(sample);
  for (const theme of ["night", "sand"]) await run({ store: login(), files, query: { design: encode({ ...mine, theme }) }, respond: google(sample) });
  const saved = JSON.parse(files["/docs/fitget/designs.json"]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].theme, "sand");
});

test("a misspelled Parameter says which name is missing", async () => {
  assert.match(shown(await run({ family: "medium", parameter: "Evning", store: login(), files: stored(sample), respond: google(sample) })), /No medium design named "Evning"/);
});

test("a Parameter ending in mac draws at the Mac's sizes, with or without a design's name", async () => {
  const width = (out) => out.widget.children[0].size.width;
  const large = { ...mine, name: "Big Mac", size: "large", items: [{ block: "table", x: 0, y: 0, w: 4, h: 4 }] };
  const files = { ...stored(sample), "/cloud/fitget/designs.json": JSON.stringify([large]) };
  const show = (parameter) => run({ family: "large", parameter, store: login(), files, respond: google(sample) });
  const phone = width(await show(null));
  for (const parameter of ["mac", "Mac ", "Big Mac, mac"]) assert.equal(width(await show(parameter)), 344 - 28, parameter);
  assert.equal(width(await show("big mac")), phone);
  assert.match(shown(await show("Other, mac")), /No large design named "Other"/);
});

test("after midnight, sleep and vitals show yesterday until today's arrive, and totals start again", () => {
  const nights = last([{ asleep: 400, awake: 20, deep: 60, rem: 80, light: 260, start: 0, end: 420 }, undefined]);
  const d = data({ sleep: nights, "daily-heart-rate-variability": last([48, undefined]), steps: last([9000, undefined]) });
  assert.equal(d.now("sleep"), 400);
  assert.equal(d.waiting("hrv"), true);
  assert.equal(d.now("steps"), null);
  const text = texts(drawDesign(one("sleep", 2, 2), d)).join(" ");
  assert.match(text, /Yesterday/);
  assert.match(text, /6 h 40 m/);
  assert.equal(data({ "daily-heart-rate-variability": last([48, undefined, undefined]) }).now("hrv"), null);
});

test("a design link pasted before signing in is saved, and says sign-in is still needed", async () => {
  const files = {};
  const out = await run({ files, clipboard: `scriptable:///run/fitget?design=${encode(mine)}`, answers: ["Paste link"], respond: offline });
  assert.equal(JSON.parse(files["/docs/fitget/designs.json"])[0].name, "Évening");
  assert.match(out.alerts.at(-1).message, /isn't signed in to Google yet/);
});

test("a broken design link explains itself and saves nothing", async () => {
  const out = await run({ store: login(), files: {}, query: { design: encode(mine).slice(0, 40) }, respond: google(sample) });
  assert.match(out.alerts[0].message, /incomplete/);
  assert.deepEqual(out.files, {});
});

test("a design the Mac sent through iCloud reaches the widget with nothing done on the phone", async () => {
  const files = { ...stored(sample), "/cloud/fitget/designs.json": JSON.stringify([mine]) };
  assert.match(shown(await run({ family: "medium", store: login(), files, respond: google(sample) })), /Sleep Today 7 d 30 d 1 y/);
});

test("a sent design beats one scanned earlier under the same name, and a broken one is skipped", async () => {
  const files = stored(sample);
  await run({ store: login(), files, query: { design: encode({ ...mine, items: [{ block: "table", x: 0, y: 0, w: 4, h: 2, options: { set: "Heart" } }] }) }, respond: google(sample) });
  files["/cloud/fitget/designs.json"] = JSON.stringify([{ ...mine, name: "x", items: [{ block: "nope", x: 0, y: 0, w: 1, h: 1 }] }, mine]);
  assert.match(shown(await run({ family: "medium", store: login(), files, respond: google(sample) })), /Sleep Today/);
});

test("fitget still works when Scriptable has no iCloud", async () => {
  const files = stored(sample);
  await run({ store: login(), files, icloud: false, query: { design: encode(mine) }, respond: google(sample) });
  assert.match(shown(await run({ family: "medium", store: login(), files, icloud: false, respond: google(sample) })), /Sleep Today/);
});

for (const family of ["small", "medium", "large", "accessoryRectangular", "accessoryCircular", "accessoryInline"]) {
  test(`${family} works with no design of your own`, async () => {
    for (const history of [sample, {}]) {
      const out = await run({ family, store: login(), respond: google(history) });
      assert.ok(texts(out.widget).length);
      assert.doesNotMatch(shown(out), GARBAGE);
    }
  });
}

// ---------- Signing in ----------

const values = { code: "4/0A+b", verifier: "v", redirect: "http://127.0.0.1:5000", id: "client", secret: "s" };

test("scanning the sign-in QR code signs in and shows the data", async () => {
  const out = await run({ query: values, respond: google(sample) });
  assert.match(out.requests[0].body, /code=4%2F0A%2Bb&code_verifier=v&redirect_uri=http%3A%2F%2F127.0.0.1%3A5000/);
  assert.equal(JSON.parse(out.store["fitget.login"]).refreshToken, "refresh-2");
  assert.deepEqual(out.alerts, []);
  assert.equal(out.presented, "large");
});

test("the copied sign-in link works too", async () => {
  const clipboard = "scriptable:///run/fitget?" + Object.entries(values).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const out = await run({ clipboard, answers: ["Paste link"], respond: google(sample) });
  assert.equal(out.presented, "large");
});

test("a sign-in made on the Mac moves from iCloud into the Keychain, and the iCloud copy is deleted", async () => {
  const files = { "/cloud/fitget/login.json": login()["fitget.login"] };
  const store = {};
  const out = await run({ family: "small", store, files, respond: google(sample) });
  assert.equal(JSON.parse(store["fitget.login"]).refreshToken, "refresh-1");
  assert.equal(files["/cloud/fitget/login.json"], undefined);
  assert.doesNotMatch(shown(out), /Sign in/);
});

test("a used QR code explains itself and saves nothing", async () => {
  const out = await run({ query: values, respond: async () => [400, { error: "invalid_grant" }] });
  assert.match(out.alerts[0].message, /works once/);
  assert.deepEqual(out.store, {});
});
