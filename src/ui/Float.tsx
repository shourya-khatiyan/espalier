/** A floating panel over the canvas: commit files, diffs, compare, dialogs. */
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Shows `children` in a panel with a dimmed backdrop. Escape or a click on the backdrop closes it; Tab stays inside. */
export function Float({ label, onClose, className = "", style, clearScrim = false, children }: {
  label: string; onClose: () => void; className?: string; style?: CSSProperties; clearScrim?: boolean; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => back?.focus?.();
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    } else if (e.key === "Tab" && box.current) {
      const all = [...box.current.querySelectorAll<HTMLElement>("button:not(:disabled), input, textarea, select, [tabindex='0']")];
      if (all.length === 0) return;
      const [first, last] = [all[0], all[all.length - 1]];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  return createPortal(
    <>
      <div className={`scrim${clearScrim ? " clear" : ""}`} onMouseDown={onClose} />
      <div ref={box} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={`float ${className}`} style={style} onKeyDown={onKey}>
        {children}
      </div>
    </>,
    document.body,
  );
}
