import { useLayoutEffect, useRef } from "react";
import { type WidgetNode, THEMES } from "../engine";
import { fitText, renderWidget, type Scheme } from "../render";

/** A widget tree drawn at its real size in points, scaled to fit. */
export function WidgetView({ tree, width, height, scale, scheme, theme, flat = false }: {
  tree: WidgetNode; width: number; height: number; scale: number; scheme: Scheme; theme: string; flat?: boolean;
}) {
  const holder = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const parent = holder.current;
    if (!parent) return;
    const element = renderWidget(tree, scheme);
    element.classList.add("widget");
    if (flat) element.classList.add("flat");
    Object.assign(element.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` });
    if (THEMES[theme]?.transparent) Object.assign(element.style, { background: "rgb(20 20 24 / .38)", backdropFilter: "blur(14px)" });
    parent.replaceChildren(element);
    fitText(element);
  }, [tree, width, height, scale, scheme, theme, flat]);
  return <div ref={holder} className="widget-holder" style={{ width: width * scale, height: height * scale }} />;
}
