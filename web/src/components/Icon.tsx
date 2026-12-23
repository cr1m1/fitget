import { ICONS } from "../icons";

/** One of the designer's own icons by name, or an Apple symbol's stand-in. */
export function Icon({ name, symbol }: { name?: string; symbol?: string }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[symbol ?? `ui.${name ?? ""}`] ?? "" }} />;
}
