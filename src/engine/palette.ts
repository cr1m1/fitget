export type HueName = keyof typeof HUES;
export const HUES: Record<"violet" | "aqua" | "orange" | "blue" | "magenta" | "yellow" | "green" | "red", [string, string]> = {
  violet: ["#6a4ce2", "#9887ef"], aqua: ["#00b894", "#00a888"], orange: ["#f47230", "#e76624"], blue: ["#257de0", "#338ced"],
  magenta: ["#ee7fac", "#e24d8b"], yellow: ["#f2a600", "#d28e05"], green: ["#008a17", "#0aac23"], red: ["#ec4647", "#eb6263"],
};
// `mode` fixes light or dark text on backgrounds that don't follow the phone's appearance.
export type Mode = "auto" | "light" | "dark";
export interface Theme { name: string; mode: Mode; colors?: [string, string]; transparent?: boolean }
export const AUTO_THEME: Theme = { name: "Automatic", mode: "auto" };
export const THEMES: Record<string, Theme> = {
  auto: AUTO_THEME,
  black: { name: "Black", mode: "dark", colors: ["#000000", "#000000"] },
  night: { name: "Night", mode: "dark", colors: ["#1c2350", "#0b0d1f"] },
  forest: { name: "Forest", mode: "dark", colors: ["#14463c", "#081d1a"] },
  plum: { name: "Plum", mode: "dark", colors: ["#4a1942", "#1b0a1e"] },
  sand: { name: "Sand", mode: "light", colors: ["#fbf3e4", "#f1dfc4"] },
  sky: { name: "Sky", mode: "light", colors: ["#e4f1ff", "#c3dcf7"] },
  glass: { name: "Glass", mode: "dark", transparent: true },
};
