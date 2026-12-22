import { type Day, localDay } from "./dates";
import { type HealthData, metricById } from "./metrics";

// ---------- Formatting ----------

/** A real minus sign, and none at all on a value that rounds to zero. */
export const minus = (string: string) => (/[1-9]/.test(string) ? string.replace("-", "−") : string.replace("-", ""));
export const plain = (n: number, decimals = 0) => minus(n.toLocaleString([], { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
export const duration = (minutes: number) => { const m = Math.round(minutes); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };
export const clockTime = (minutes: number) => new Date(2000, 0, 1, 0, Math.round(minutes)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const shortName = (id: string) => metricById(id).short ?? metricById(id).name;

export function format(id: string, value: number | null) {
  const { unit, decimals = 0, signed } = metricById(id);
  if (value === null) return "–";
  if (unit === "duration") return duration(value);
  if (unit === "clock") return clockTime(value);
  const number = `${signed && value > 0 ? "+" : ""}${plain(value, decimals)}`;
  return unit === "%" || unit === "×" || unit === "/min" ? `${number}${unit}` : unit ? `${number} ${unit}` : number;
}

/** A difference, such as "+12m" or "−3 ms". Clock times differ by minutes. */
export function difference(id: string, change: number) {
  const { unit } = metricById(id);
  const size = unit === "duration" || unit === "clock" ? duration(Math.abs(change)) : format(id, Math.abs(change)).replace("+", "");
  return `${!/[1-9]/.test(size) ? "±" : change < 0 ? "−" : "+"}${size}`;
}

export const dayName = (day: Day, weekday: "short" | "narrow" | "long" = "short") => new Date(`${day}T12:00`).toLocaleDateString([], { weekday });
export const monthName = (day: Day) => new Date(`${day}T12:00`).toLocaleDateString([], { month: "short" });

export function updatedAt(d: HealthData) {
  const at = new Date(d.fetchedAt);
  return localDay(at) === d.today
    ? at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : at.toLocaleDateString([], { day: "numeric", month: "short" });
}
