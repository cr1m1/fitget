import { type ReactNode, useEffect, useRef } from "react";
import { Icon } from "./Icon";

/** A modal dialog. Escape and the close button call onClose. */
export function Dialog({ open, title, onClose, children, id }: { open: boolean; title: string; onClose: () => void; children: ReactNode; id: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} id={id} aria-labelledby={`${id}-title`} onClose={onClose}>
      <div className="top">
        <h2 id={`${id}-title`}>{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      {open && children}
    </dialog>
  );
}
