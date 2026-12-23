// Running fitget inside Scriptable on the phone: the widget, and the menus when you open the script.

import { typesFor } from "../engine/blocks";
import { type TypeId, TYPES } from "../engine/datatypes";
import { MINUTE } from "../engine/dates";
import { checkDesign, DEFAULTS, type Design, drawDesign, MAC_FRAMES, type PackedDesign, unpackDesign } from "../engine/designs";
import { signedIn, SignedOut, signIn } from "../engine/google";
import { adoptLogin, cloud, files, loadHistory } from "../engine/history";
import { LOCK, LOCK_METRICS } from "../engine/lock";
import { hue, icon, ink, paragraph, setMode, tone } from "../engine/look";
import { HealthData, metricById } from "../engine/metrics";

export function messageWidget(symbol: string, message: string) {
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

// ---------- Running on the phone ----------

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const sameDesign = (a: Design, b: Design) => a.size === b.size && sameName(a.name, b.name);

/** Designs added on this phone, then the ones the Mac sent through iCloud, which win a name clash and count as newer. */
export async function savedDesigns() {
  const sent = ((await cloud.read<unknown[]>("designs").catch(() => null)) ?? []).flatMap((design) => {
    try { return [checkDesign(design)]; } catch { return []; }
  });
  const here = files.read<Design[]>("designs") ?? [];
  return [...here.filter((design) => !sent.some((other) => sameDesign(design, other))), ...sent];
}

/**
 * What a widget's Parameter asks for: a design's name, "mac", or both, as in "Sleep lab, mac".
 * A Mac shows iPhone widgets in its own, smaller sizes and doesn't say so, so "mac" is how the widget finds out.
 */
export function readParameter(parameter: string | null | undefined, designs: Design[]): { name: string; mac: boolean } {
  const text = (parameter ?? "").trim();
  const rest = /^(.*?)(?:^|[\s,]+)mac$/i.exec(text)?.[1];
  // A design can be called "Big Mac".
  return rest === undefined || designs.some((design) => sameName(design.name, text)) ? { name: text, mac: false } : { name: rest, mac: true };
}

/** The design with that name, or the newest saved one of the widget's size, or the built-in one. */
export function chooseDesign(designs: Design[], family: string, name = ""): Design {
  const fits = designs.filter((design) => design.size === family);
  if (name) {
    const named = fits.find((design) => sameName(design.name, name));
    if (!named) throw new Error(`No ${family} design named "${name}"`);
    return named;
  }
  return fits[fits.length - 1] ?? (DEFAULTS as Partial<Record<string, Design>>)[family] ?? DEFAULTS.large;
}

export async function runInWidget() {
  const family = config.widgetFamily ?? "large";
  const maxAge = args.widgetAction?.id === "refresh" ? 0 : 5 * MINUTE;
  let widget: ListWidget;
  try {
    const lock = LOCK[family];
    await adoptLogin();
    if (lock) {
      const { history } = await loadHistory([...new Set(LOCK_METRICS.flatMap((id) => metricById(id).needs))], { maxAge, inWidget: true });
      lock((widget = new ListWidget()), new HealthData(history));
    } else {
      const designs = await savedDesigns();
      const { name, mac } = readParameter(args.widgetParameter, designs);
      const design = chooseDesign(designs, family, name);
      const { history } = await loadHistory(typesFor(design), { maxAge, inWidget: true });
      widget = drawDesign(design, new HealthData(history), mac ? MAC_FRAMES[design.size] : undefined);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    widget = error instanceof SignedOut ? messageWidget("person.crop.circle.badge.exclamationmark", "Sign in again from your Mac")
      : message.includes('design') ? messageWidget("questionmark.square.dashed", message)
      : messageWidget("wifi.slash", "Can't reach Google Health");
  }
  widget.url = `${URLScheme.forRunningScript()}?show=today`;
  widget.refreshAfterDate = new Date(Date.now() + 30 * MINUTE);
  Script.setWidget(widget);
}

export function ask(heading: string, message: string, actions: string[] = []) {
  const alert = new Alert();
  alert.title = heading;
  alert.message = message;
  actions.forEach((action) => { alert.addAction(action); });
  alert.addCancelAction("Close");
  return alert.presentAlert();
}

export function parseLink(link: string | null): Record<string, string> {
  const query = /^scriptable:\/\/\/run\/[^?]+\?(.+)$/.exec((link ?? "").trim())?.[1];
  return query ? Object.fromEntries(query.split("&").map((pair) => pair.split("=").map(decodeURIComponent) as [string, string])) : {};
}

/** Designs travel as base64url JSON. */
export function readDesign(encoded: string) {
  const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
  let design: Design;
  try {
    design = unpackDesign(JSON.parse(Data.fromBase64String(base64 + "=".repeat((4 - (base64.length % 4)) % 4)).toRawString()) as PackedDesign);
  } catch {
    throw new Error("The design link is incomplete. Copy or scan it again.");
  }
  return checkDesign(design);
}

export async function showDesign(design: Design) {
  const { history, problems } = await loadHistory(typesFor(design), { maxAge: MINUTE, inWidget: false });
  if (problems.length) await ask("Some data is missing", problems.join("\n"));
  const widget = drawDesign(design, new HealthData(history));
  await { small: () => widget.presentSmall(), medium: () => widget.presentMedium(), large: () => widget.presentLarge() }[design.size]();
}

/** Puts this phone's history on the clipboard, so the designer can preview with real numbers. */
export async function copyHistory() {
  const { history, problems } = await loadHistory(Object.keys(TYPES) as TypeId[], { maxAge: 60 * MINUTE, inWidget: false });
  Pasteboard.copy(JSON.stringify({ fitgetHistory: 1, history }));
  await ask("Your data is copied", `Paste it into the designer on your Mac. It's your health data, so don't paste it anywhere else.${problems.length ? `\n\nNot available:\n${problems.join("\n")}` : ""}`);
}

export async function runInApp() {
  await adoptLogin();
  let link: Record<string, string> = args.queryParameters ?? {};
  if (!link.code && !link.design && !signedIn()) {
    const choice = await ask("Sign in to fitget", "On your Mac, run npm start in the fitget folder and choose Sign in with Google. If it showed you a QR code, scan it or copy its link and paste it here.", ["Paste link"]);
    if (choice === -1) return;
    link = parseLink(Pasteboard.paste());
    if (!link.code && !link.design) { await ask("No sign-in link found", "Copy the link from the page on your Mac and try again."); return; }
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
      { label: "Copy my data for the designer", run: copyHistory },
    ];
    const choice = await ask("fitget", "Pick a design to preview it.", actions.map((a) => a.label));
    return actions[choice]?.run();
  }
  return addDesign(link.design);
}

export async function pasteDesign() {
  const { design } = parseLink(Pasteboard.paste());
  return design ? addDesign(design) : ask("No design link found", "In the designer, choose Send to iPhone, then Copy link.");
}

/** Saving a design under a name that exists at that size replaces it. */
export async function addDesign(encoded: string) {
  const design = readDesign(encoded);
  const others = (files.read<Design[]>("designs") ?? []).filter((saved) => !sameDesign(saved, design));
  files.write("designs", [...others, design]);
  const ready = signedIn();
  await ask(`"${design.name}" is saved`, `Add a ${design.size} Scriptable widget and set its Script to fitget. It shows your newest ${design.size} design.${ready ? "" : "\n\nfitget isn't signed in to Google yet. On your Mac, run npm start in the fitget folder and choose Sign in with Google."}`);
  if (ready) await showDesign(design);
}
