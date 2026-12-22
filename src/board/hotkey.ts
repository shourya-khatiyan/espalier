/** Turning a key press into the global shortcut text the app saves, like "Ctrl+Alt+Shift+E". */

type Press = { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };

/** The shortcut for `e`, or null while only modifiers are down, without Ctrl, Alt or the OS key (it would block
 * typing), or for a key other than a letter, digit, F-key or Space. Uses the key's place, so layouts do not matter. */
export function accelFrom(e: Press): string | null {
  const main = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? (/^F([1-9]|1\d|2[0-4])$/.test(e.code) || e.code === "Space" ? e.code : null);
  if (!main || !(e.ctrlKey || e.altKey || e.metaKey)) return null;
  const mods = [e.metaKey && "Super", e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean);
  return [...mods, main].join("+");
}
