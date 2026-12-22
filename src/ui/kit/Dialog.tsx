/** Modal dialogs: a title bar with a close button, a scrolling body and an optional footer of buttons. */
import { Dialog as Base } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

/** A centred modal window. Escape, the close button or a click outside calls `onClose`. A `bare` dialog has no
 * title bar or padding (its title is still read by screen readers), for search-style panels; `className` adds
 * the caller's layout. */
export function Dialog({ title, open, onClose, footer, children, size = "md", bare = false, className = "" }: {
  title: string; open: boolean; onClose: () => void; footer?: ReactNode; children: ReactNode; size?: "sm" | "md" | "lg"; bare?: boolean; className?: string;
}) {
  return (
    <Base.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Base.Portal>
        <Base.Backdrop className="k-scrim" />
        <Base.Popup className={`k-dialog k-${size} ${className}`}>
          {bare ? (
            <>
              <Base.Title className="sr-only">{title}</Base.Title>
              {children}
            </>
          ) : (
            <>
              <div className="k-dialog-head">
                <Base.Title className="k-dialog-title">{title}</Base.Title>
                {/* no tooltip here: the dialog focuses this button on open, which would pop the tooltip at once */}
                <Base.Close className="k-ibtn k-s28" aria-label="Close">
                  <X size={16} strokeWidth={1.75} aria-hidden />
                </Base.Close>
              </div>
              <div className="k-dialog-body">{children}</div>
            </>
          )}
          {footer && <div className="k-dialog-foot">{footer}</div>}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}
