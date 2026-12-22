/** The app's text buttons. */
import type { ComponentProps } from "react";

/** Button props: every native button prop plus the look. */
export type ButtonProps = ComponentProps<"button"> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" };

/** A text button. `primary` is the one main action, `danger` is for actions that lose work, `ghost` sits in toolbars. */
export function Button({ variant = "secondary", size = "md", className = "", type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={`k-btn k-${variant}${size === "sm" ? " k-sm" : ""} ${className}`} {...rest} />;
}
