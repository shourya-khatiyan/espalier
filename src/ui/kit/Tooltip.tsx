/** Hover and focus labels for controls, after a short pause. */
import { Tooltip as Base } from "@base-ui/react/tooltip";
import type { ReactElement } from "react";

/** Shows `label` (and an optional keyboard `shortcut`) above `children` after 300 ms of hover or on keyboard focus.
 * `children` must be one element that accepts a ref and props, such as a `<button>`. */
export function Tooltip({ label, shortcut, children }: { label: string; shortcut?: string; children: ReactElement }) {
  return (
    <Base.Root>
      <Base.Trigger delay={300} render={children} />
      <Base.Portal>
        <Base.Positioner sideOffset={6} collisionPadding={8} className="k-layer">
          <Base.Popup className="k-tip">
            {label}
            {shortcut && <kbd>{shortcut}</kbd>}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
