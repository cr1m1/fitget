import { useEffect } from "react";
import { Icon } from "./Icon";

/** A sentence for the person. Problems are red and stay until they're read; news leaves by itself. */
export interface Notice { text: string; kind: "news" | "problem"; undo?: (() => void) | undefined }

export function NoticeBar({ notice, onClose }: { notice: Notice | null; onClose: () => void }) {
  useEffect(() => {
    if (notice?.kind !== "news") return;
    const timer = setTimeout(onClose, 6000);
    return () => { clearTimeout(timer); };
  }, [notice, onClose]);
  if (!notice) return null;
  return (
    <div id="notice" className={notice.kind} role={notice.kind === "problem" ? "alert" : "status"}>
      <Icon name={notice.kind === "problem" ? "alert" : "check"} />
      <span>{notice.text}</span>
      {notice.undo && <button type="button" className="small" onClick={notice.undo}>Undo</button>}
      <button type="button" className="plain" aria-label="Dismiss" onClick={onClose}><Icon name="close" /></button>
    </div>
  );
}
