import { fetchDays, type TypeId, type Values } from "./datatypes";
import { addDays, type Day, DAY, later, localDay, today } from "./dates";
import { accessToken, type Login, LOGIN, save, SignedOut } from "./google";
import { host, now } from "./host";

// ---------- History on the phone ----------
// Each type has its own file, so widgets that refresh together never overwrite each other's data.
// A file is { since, fetchedAt, days: { "2026-12-21": value } }.

export interface History<K extends TypeId = TypeId> { since: Day; fetchedAt: number; days: Partial<Record<Day, Values[K]>> }
export type Histories = { [K in TypeId]?: History<K> };

export const YEAR = 365;
/** JSON kept on this device, one file per name. */
export const files = {
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- JSON.parse can't check the shape; the caller names what it wrote
  read<T>(name: string): T | null {
    const text = host().storage.read(name);
    return text === null ? null : (JSON.parse(text) as T);
  },
  write(name: string, value: unknown) { host().storage.write(name, JSON.stringify(value)); },
};

/** JSON another device left here: on the phone, fitget/designs.json and, once, fitget/login.json in iCloud. */
export const cloud = {
  async read<T>(name: string): Promise<T | null> {
    const text = await host().inbox.read(name);
    return text === null ? null : (JSON.parse(text) as T);
  },
  remove(name: string) { host().inbox.remove(name); },
};

/** Moves a login the Mac signed in with into this phone's Keychain, and off iCloud. */
export async function adoptLogin() {
  const login = await cloud.read<Login>("login").catch(() => null);
  if (!login) return;
  save(LOGIN, login);
  cloud.remove("login");
}

/** Brings one type up to date. After the first long fetch, only the days since the last one are asked for again. */
export async function syncType<K extends TypeId>(type: K, { maxAge, back }: { maxAge: number; back: number }, headers: () => Promise<Record<string, string>>): Promise<History<K>> {
  const saved = files.read<History<K>>(type);
  const day = today();
  const wanted = addDays(day, -back);
  const enough = saved !== null && saved.since <= wanted;
  if (enough && now() - saved.fetchedAt < maxAge) return saved;
  // Go a week further back than the last fetch, because Google adds and corrects recent days late.
  const start = enough ? later(saved.since, addDays(localDay(new Date(saved.fetchedAt)), -7)) : wanted;
  const fresh = await fetchDays(type, start, addDays(day, 1), await headers());
  const kept = Object.entries(saved?.days ?? {}).filter(([day]) => day < start);
  const history: History<K> = { since: enough ? saved.since : wanted, fetchedAt: now(), days: { ...Object.fromEntries(kept), ...fresh } };
  files.write(type, history);
  return history;
}

/** Loads the types a design needs. A type that fails falls back to its saved history. */
export async function loadHistory(types: TypeId[], { maxAge, inWidget }: { maxAge: number; inWidget: boolean }) {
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
      const back = inWidget ? (saved ? Math.round((Date.parse(today()) - Date.parse(saved.since)) / DAY) : 28) : YEAR;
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
