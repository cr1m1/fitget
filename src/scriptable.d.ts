// The part of Scriptable's API (scriptable.app/docs, 1.8.5) that fitget uses. The engine sees nothing else:
// no DOM, no Node. designer/shim.js implements the same surface for tests, the designer and the Mac app.

declare class Color {
  constructor(hex: string, alpha?: number);
  static dynamic(light: Color, dark: Color): Color;
  static white(): Color;
}
declare class Size { constructor(width: number, height: number); readonly width: number; readonly height: number; }
declare class Point { constructor(x: number, y: number); }
declare class Rect { constructor(x: number, y: number, width: number, height: number); }
declare class LinearGradient { colors: Color[]; locations: number[]; }

interface Font { readonly __font: unique symbol }
declare const Font: {
  mediumSystemFont(size: number): Font;
  semiboldSystemFont(size: number): Font;
  semiboldRoundedSystemFont(size: number): Font;
  boldSystemFont(size: number): Font;
  boldRoundedSystemFont(size: number): Font;
  regularSystemFont(size: number): Font;
  regularRoundedSystemFont(size: number): Font;
  systemFont(size: number): Font;
};

interface Image { readonly __image: unique symbol }

interface WidgetText { font: Font; textColor: Color; lineLimit: number; minimumScaleFactor: number }
interface WidgetImage { imageSize: Size; tintColor: Color }
interface WidgetSpacer { length: number | null }

interface WidgetContainer {
  spacing: number;
  backgroundColor: Color;
  backgroundGradient: LinearGradient;
  url: string;
  addText(text: string): WidgetText;
  addImage(image: Image): WidgetImage;
  addSpacer(length?: number | null): WidgetSpacer;
  addStack(): WidgetStack;
  addProgress(value: number, options: { style: "circular"; progressColor: Color; trackColor: Color; thickness: number }): WidgetStack;
  setPadding(top: number, leading: number, bottom: number, trailing: number): void;
}
interface WidgetStack extends WidgetContainer {
  size: Size;
  cornerRadius: number;
  layoutVertically(): void;
  layoutHorizontally(): void;
  topAlignContent(): void;
  centerAlignContent(): void;
  bottomAlignContent(): void;
  setAction(title: string, options: { id: string }): void;
}
declare class ListWidget implements WidgetContainer {
  spacing: number;
  backgroundColor: Color;
  backgroundGradient: LinearGradient;
  backgroundStyle: "default" | "transparent";
  addAccessoryWidgetBackground: boolean;
  refreshAfterDate: Date;
  url: string;
  addText(text: string): WidgetText;
  addImage(image: Image): WidgetImage;
  addSpacer(length?: number | null): WidgetSpacer;
  addStack(): WidgetStack;
  addProgress(value: number, options: { style: "circular"; progressColor: Color; trackColor: Color; thickness: number }): WidgetStack;
  setPadding(top: number, leading: number, bottom: number, trailing: number): void;
  presentSmall(): Promise<void>;
  presentMedium(): Promise<void>;
  presentLarge(): Promise<void>;
}

declare class Path {
  move(point: Point): void;
  addLine(point: Point): void;
  addRoundedRect(rect: Rect, cornerWidth: number, cornerHeight: number): void;
}
declare class DrawContext {
  size: Size;
  opaque: boolean;
  respectScreenScale: boolean;
  addPath(path: Path): void;
  setFillColor(color: Color): void;
  setStrokeColor(color: Color): void;
  setLineWidth(width: number): void;
  fillPath(): void;
  strokePath(): void;
  fillEllipse(rect: Rect): void;
  getImage(): Image;
}

declare class Alert {
  title: string;
  message: string;
  addAction(title: string): void;
  addCancelAction(title: string): void;
  presentAlert(): Promise<number>;
}
declare class Request {
  constructor(url: string);
  method: string;
  headers: Record<string, string>;
  body: string;
  timeoutInterval: number;
  response: { statusCode: number };
  loadJSON(): Promise<unknown>;
}

interface FileManager {
  documentsDirectory(): string;
  joinPath(a: string, b: string): string;
  fileExists(path: string): boolean;
  createDirectory(path: string, intermediate: boolean): void;
  readString(path: string): string;
  writeString(path: string, value: string): void;
  remove(path: string): void;
  downloadFileFromiCloud(path: string): Promise<void>;
}
declare const FileManager: { local(): FileManager; iCloud(): FileManager };
declare const Data: { fromBase64String(base64: string): { toRawString(): string } };
declare const SFSymbol: { named(name: string): { image: Image; applyFont(font: Font): void } };
declare const Keychain: { contains(key: string): boolean; get(key: string): string; set(key: string, value: string): void };
declare const Pasteboard: { paste(): string | null; copy(text: string): void };
declare const Device: { screenSize(): Size };
declare const URLScheme: { forRunningScript(): string };
declare const Script: { setWidget(widget: ListWidget): void; complete(): void };
declare const config: { runsInWidget: boolean; runsInAccessoryWidget: boolean; widgetFamily: string | null };
declare const args: { queryParameters: Record<string, string> | null; widgetParameter: string | null; widgetAction: { id: string } | null };

/** Set by the designer and the tests to receive the engine's functions instead of running the script. */
// eslint-disable-next-line @typescript-eslint/consistent-type-imports -- a top-level import would turn this file of globals into a module
declare const fitgetHost: ((api: import("./engine/api").Api) => void) | undefined;
