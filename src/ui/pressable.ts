/** Props that make a non-button element act like a button: focusable, and Enter or Space runs `run`.
 * Keys are kept from the surrounding list, whose own Enter and Space act on files. */
import type { KeyboardEvent } from "react";

export function pressable(run: () => void) {
  return {
    role: "button" as const,
    tabIndex: 0,
    onClick: run,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      e.stopPropagation();
      run();
    },
  };
}
