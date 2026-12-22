/** A small panel that opens from a button and closes on a click outside. */
import { Popover as Base } from "@base-ui/react/popover";
import type { ReactElement, ReactNode } from "react";

/** Opens `children` under `trigger` (one button element) on click. With `open` and `onOpenChange` it can also be
 * opened from elsewhere, like a key press. */
export function Popover({ trigger, children, open, onOpenChange, className = "" }: {
  trigger: ReactElement; children: ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void; className?: string;
}) {
  return (
    <Base.Root open={open} onOpenChange={onOpenChange && ((o) => onOpenChange(o))}>
      <Base.Trigger render={trigger} />
      <Base.Portal>
        <Base.Positioner className="k-layer" sideOffset={6} collisionPadding={8}>
          <Base.Popup className={`k-pop ${className}`}>{children}</Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
