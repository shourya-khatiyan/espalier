/** Square buttons that show only an icon, always with a tooltip and an accessible name. */
import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { Tooltip } from "./Tooltip";

/** IconButton props: the required `label` names the button for screen readers and in its tooltip. */
export type IconButtonProps = Omit<ComponentProps<"button">, "children"> & {
  label: string;
  shortcut?: string;
  icon: LucideIcon;
  size?: 24 | 28;
  danger?: boolean;
  /** shows the button as switched on */
  pressed?: boolean;
};

/** An icon-only button (24 or 28 px) with a tooltip showing `label` and `shortcut`. */
export function IconButton({ label, shortcut, icon: Glyph, size = 28, danger, pressed, className = "", type = "button", ...rest }: IconButtonProps) {
  return (
    <Tooltip label={label} shortcut={shortcut}>
      <button
        type={type}
        aria-label={label}
        aria-pressed={pressed}
        className={`k-ibtn k-s${size}${danger ? " k-danger" : ""} ${className}`}
        {...rest}
      >
        <Glyph size={16} strokeWidth={1.75} aria-hidden />
      </button>
    </Tooltip>
  );
}
