// Ready-made designs that both designers offer. Each is a normal design that can be edited.
import type { Design, Item } from "./designs";

const place = (block: string, x: number, y: number, w: number, h: number, options?: Item["options"]): Item => ({ block, x, y, w, h, ...(options && { options }) });

export const PRESETS: Design[] = [
  { name: "Morning check", size: "large", theme: "auto", items: [
    place("recovery", 0, 0, 2, 2), place("signals", 2, 0, 2, 2), place("sleep", 0, 2, 2, 2), place("tonight", 2, 2, 2, 1), place("debt", 2, 3, 2, 1)] },
  { name: "Sleep lab", size: "large", theme: "night", items: [
    place("sleep", 0, 0, 4, 2), place("schedule", 0, 2, 2, 2), place("debt", 2, 2, 2, 1), place("regularity", 2, 3, 2, 1)] },
  { name: "Long view", size: "large", theme: "auto", items: [
    place("table", 0, 0, 4, 2, { set: "Overview" }), place("bars", 0, 2, 2, 2, { metric: "steps", range: 365 }), place("trend", 2, 2, 2, 2, { metric: "hrv", range: 365 })] },
  { name: "Fuel", size: "large", theme: "sand", items: [
    place("macros", 0, 0, 2, 2), place("energy", 2, 0, 2, 2), place("weight", 0, 2, 2, 2), place("proteinWeight", 2, 2, 2, 1), place("goal", 2, 3, 2, 1, { metric: "water" })] },
  { name: "Training", size: "large", theme: "forest", items: [
    place("rings", 0, 0, 4, 1, { metric: "steps", second: "zone", third: "activeKcal" }), place("load", 0, 1, 2, 2), place("workouts", 2, 1, 2, 2), place("calendar", 0, 3, 4, 1, { metric: "zone" })] },
  { name: "Patterns", size: "large", theme: "plum", items: [
    place("link", 0, 0, 2, 2, { metric: "steps", other: "sleep" }), place("link", 2, 0, 2, 2, { metric: "sleep", other: "hrv", when: "Same day" }), place("changes", 0, 2, 2, 2), place("weekdays", 2, 2, 2, 2, { metric: "sleep" })] },
  { name: "Glance", size: "medium", theme: "auto", items: [
    place("sleep", 0, 0, 2, 2), place("number", 2, 0, 2, 1, { metric: "hrv" }), place("macros", 2, 1, 2, 1)] },
  { name: "Eight numbers", size: "medium", theme: "auto", items: [
    ...["sleep", "hrv", "restingHr", "recovery"].map((metric, x) => place("number", x, 0, 1, 1, { metric })), ...["steps", "zone", "eaten", "water"].map((metric, x) => place("goal", x, 1, 1, 1, { metric }))] },
  { name: "Year of steps", size: "medium", theme: "auto", items: [place("calendar", 0, 0, 4, 2, { metric: "steps" })] },
  { name: "Pocket", size: "small", theme: "auto", items: [place("today", 0, 0, 2, 2)] },
  { name: "Recovery", size: "small", theme: "black", items: [place("recovery", 0, 0, 2, 2)] },
  { name: "Balance", size: "small", theme: "sky", items: [place("debt", 0, 0, 2, 1), place("goal", 0, 1, 1, 1, { metric: "steps" }), place("goal", 1, 1, 1, 1, { metric: "protein" })] },
];
