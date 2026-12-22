// Devices the preview can show. iPhone widget sizes come from the engine's table for each screen width.
// Mac sizes depend on the display; these are the ones measured on a MacBook in December 2026.
import type { SizeName } from "./engine";

export interface Device { id: string; name: string; screen: [number, number]; mac?: Record<SizeName, [number, number]> }

export const DEVICES: Device[] = [
  { id: "mini", name: "iPhone mini", screen: [375, 812] },
  { id: "iphone", name: "iPhone", screen: [402, 874] },
  { id: "plus", name: "iPhone Plus", screen: [430, 932] },
  { id: "max", name: "iPhone Pro Max", screen: [440, 956] },
  { id: "mac", name: "Mac", screen: [1512, 982], mac: { small: [164, 164], medium: [344, 164], large: [344, 344] } },
];

export type Look = "light" | "dark" | "tinted";
export const LOOKS: { id: Look; name: string }[] = [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }, { id: "tinted", name: "Tinted" }];

export const deviceById = (id: string): Device => DEVICES.find((d) => d.id === id) ?? DEVICES[1] ?? { id: "iphone", name: "iPhone", screen: [402, 874] };
