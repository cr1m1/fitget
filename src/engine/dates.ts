import { now } from "./host";

// Days are local dates such as "2026-12-21", kept as text so they sort and compare.

export const MINUTE = 60_000;
export const DAY = 86_400_000;
/** A local day such as "2026-12-21". Days sort and compare as text. */
export type Day = string;
export interface CivilDate { year: number; month: number; day: number }

export const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: CivilDate) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
export const civil = (day: Day): CivilDate => { const [year = 0, month = 0, date = 0] = day.split("-").map(Number); return { year, month, day: date }; };
/** Days are "2026-12-21" strings, so they sort and compare as text. */
export const addDays = (day: Day, n: number): Day => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
export const localDay = (date: Date): Day => iso({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });
export const earlier = (a: Day, b: Day): Day => (a < b ? a : b);
export const later = (a: Day, b: Day): Day => (a < b ? b : a);
/** Today on this device, by the host's clock. */
export const today = (): Day => localDay(new Date(now()));
