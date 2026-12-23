import { useLayoutEffect, useRef } from "react";
import { type WidgetNode, THEMES } from "../engine";
import { fitText, type Look, renderWidget } from "../render";

/** A widget tree drawn at its real size in points, scaled to fit. The browser scales shapes and text, so it stays sharp. */
export function WidgetView({ tree, width, height, scale, look, theme, corner = 26 }: {
  tree: WidgetNode; width: number; height: number; scale: number; look: Look; theme: string; corner?: number;
}) {
  const holder = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const parent = holder.current;
    if (!parent) return;
    const element = renderWidget(tree, look);
    element.classList.add("widget");
    Object.assign(element.style, { width: `${width}px`, height: `${height}px`, borderRadius: `${corner}px`, transform: `scale(${scale})` });
    if (look === "tinted") Object.assign(element.style, { background: "rgb(255 255 255 / .14)", backdropFilter: "blur(18px)" });
    else if (THEMES[theme]?.transparent) Object.assign(element.style, { background: "rgb(20 20 24 / .38)", backdropFilter: "blur(14px)" });
    parent.replaceChildren(element);
    fitText(element);
  }, [tree, width, height, scale, look, theme, corner]);
  return <div ref={holder} className="widget-holder" style={{ width: width * scale, height: height * scale }} aria-hidden="true" />;
}
