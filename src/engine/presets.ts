// Ready-made designs that both designers offer, smallest first. Each is a normal design that can be edited.
import type { Design, Item, SizeName } from "./designs";

const place = (block: string, x: number, y: number, w: number, h: number, options?: Item["options"]): Item => ({ block, x, y, w, h, ...(options && { options }) });
const preset = (size: SizeName) => (name: string, theme: string, ...items: Item[]): Design => ({ name, size, theme, items });
const [small, medium, large] = [preset("small"), preset("medium"), preset("large")];

export const PRESETS: Design[] = [
  // ----- Small: one thing at a glance -----
  small("Pocket", "auto", place("today", 0, 0, 2, 2)),
  small("Last night", "night", place("sleep", 0, 0, 2, 2)),
  small("Recovery", "black", place("recovery", 0, 0, 2, 2)),
  small("Step goal", "auto", place("goal", 0, 0, 2, 2, { metric: "steps" })),
  small("Four numbers", "auto", place("number", 0, 0, 1, 1, { metric: "sleep" }), place("number", 1, 0, 1, 1, { metric: "hrv" }), place("number", 0, 1, 1, 1, { metric: "restingHr" }), place("number", 1, 1, 1, 1, { metric: "steps" })),
  small("Four goals", "black", place("goal", 0, 0, 1, 1, { metric: "steps" }), place("goal", 1, 0, 1, 1, { metric: "zone" }), place("goal", 0, 1, 1, 1, { metric: "sleep" }), place("goal", 1, 1, 1, 1, { metric: "water" })),
  small("Bedtime", "night", place("tonight", 0, 0, 2, 1), place("debt", 0, 1, 2, 1)),
  small("Balance", "sky", place("debt", 0, 0, 2, 1), place("goal", 0, 1, 1, 1, { metric: "steps" }), place("goal", 1, 1, 1, 1, { metric: "protein" })),
  small("Heart", "plum", place("trend", 0, 0, 2, 1, { metric: "restingHr" }), place("trend", 0, 1, 2, 1, { metric: "hrv" })),
  small("Step week", "auto", place("bars", 0, 0, 2, 2, { metric: "steps" })),
  small("Calories", "sand", place("macros", 0, 0, 2, 2)),
  small("Water", "sky", place("goal", 0, 0, 2, 2, { metric: "water" })),
  small("On a streak", "forest", place("streak", 0, 0, 2, 1, { metric: "steps" }), place("rings", 0, 1, 2, 1, { metric: "steps", second: "zone", third: "activeKcal" })),
  small("Weigh-in", "auto", place("weight", 0, 0, 2, 2)),

  // ----- Medium: one topic, or two side by side -----
  medium("Glance", "auto", place("sleep", 0, 0, 2, 2), place("number", 2, 0, 2, 1, { metric: "hrv" }), place("macros", 2, 1, 2, 1)),
  medium("Sleep week", "night", place("sleep", 0, 0, 4, 2)),
  medium("Ready today", "black", place("recovery", 0, 0, 2, 2), place("signals", 2, 0, 2, 2)),
  medium("Three rings", "black", place("rings", 0, 0, 4, 2)),
  medium("Move", "forest", place("goal", 0, 0, 2, 2, { metric: "steps" }), place("load", 2, 0, 2, 1), place("workouts", 2, 1, 2, 1)),
  medium("Eight numbers", "auto",
    ...["sleep", "hrv", "restingHr", "recovery"].map((metric, x) => place("number", x, 0, 1, 1, { metric })), ...["steps", "zone", "eaten", "water"].map((metric, x) => place("goal", x, 1, 1, 1, { metric }))),
  medium("Food today", "sand", place("macros", 0, 0, 2, 2), place("goal", 2, 0, 2, 1, { metric: "protein" }), place("goal", 2, 1, 2, 1, { metric: "water" })),
  medium("In and out", "sand", place("energy", 0, 0, 4, 2)),
  medium("Wind down", "night", place("schedule", 0, 0, 2, 2), place("tonight", 2, 0, 2, 1), place("regularity", 2, 1, 2, 1)),
  medium("Heart lines", "plum", place("trend", 0, 0, 2, 2, { metric: "restingHr" }), place("trend", 2, 0, 2, 2, { metric: "hrv" })),
  medium("Year of steps", "auto", place("calendar", 0, 0, 4, 2, { metric: "steps" })),
  medium("The big table", "auto", place("table", 0, 0, 4, 2, { set: "Overview" })),
  medium("What changed", "sky", place("changes", 0, 0, 2, 2), place("link", 2, 0, 2, 2, { metric: "steps", other: "sleep" })),
  medium("Weight trend", "auto", place("weight", 0, 0, 4, 2)),

  // ----- Large: the whole picture -----
  large("Morning check", "auto",
    place("recovery", 0, 0, 2, 2), place("signals", 2, 0, 2, 2), place("sleep", 0, 2, 2, 2), place("tonight", 2, 2, 2, 1), place("debt", 2, 3, 2, 1)),
  large("Sleep lab", "night", place("sleep", 0, 0, 4, 2), place("schedule", 0, 2, 2, 2), place("debt", 2, 2, 2, 1), place("regularity", 2, 3, 2, 1)),
  large("Long view", "auto",
    place("table", 0, 0, 4, 2, { set: "Overview" }), place("bars", 0, 2, 2, 2, { metric: "steps", range: 365 }), place("trend", 2, 2, 2, 2, { metric: "hrv", range: 365 })),
  large("Fuel", "sand",
    place("macros", 0, 0, 2, 2), place("energy", 2, 0, 2, 2), place("weight", 0, 2, 2, 2), place("proteinWeight", 2, 2, 2, 1), place("goal", 2, 3, 2, 1, { metric: "water" })),
  large("Training", "forest",
    place("rings", 0, 0, 4, 1, { metric: "steps", second: "zone", third: "activeKcal" }), place("load", 0, 1, 2, 2), place("workouts", 2, 1, 2, 2), place("calendar", 0, 3, 4, 1, { metric: "zone" })),
  large("Patterns", "plum",
    place("link", 0, 0, 2, 2, { metric: "steps", other: "sleep" }), place("link", 2, 0, 2, 2, { metric: "sleep", other: "hrv", when: "Same day" }), place("changes", 0, 2, 2, 2), place("weekdays", 2, 2, 2, 2, { metric: "sleep" })),
];
