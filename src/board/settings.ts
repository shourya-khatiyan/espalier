/** App settings kept in localStorage. The theme has its own store (ui/theme.ts). */
import { useCallback, useSyncExternalStore } from "react";

export type Settings = {
  /** Show +/− line counts in file lists. */
  counts: boolean;
  /** New Changes cards start as a folder tree. */
  treeByDefault: boolean;
  /** Row buttons stay visible instead of appearing on hover. */
  alwaysShowButtons: boolean;
  /** Minutes without file changes before a worktree is "done?"; 0 turns alerts off. */
  idleMinutes: 0 | 2 | 5 | 10 | 15;
  /** Minutes between background fetches; 0 turns it off. */
  fetchMinutes: 0 | 5 | 15 | 30;
  /** Ask before closing a card. */
  confirmClose: boolean;
  /** Lines of output each terminal keeps for scrolling back; more lines use more memory. */
  scrollback: 1000 | 5000 | 10000;
};

export const DEFAULTS: Settings = { counts: true, treeByDefault: false, alwaysShowButtons: false, idleMinutes: 5, fetchMinutes: 15, confirmClose: true, scrollback: 1000 };
const KEY = "espalier.settings";
const IDLE = [0, 2, 5, 10, 15];
const FETCH = [0, 5, 15, 30];
export const SCROLLBACK = [1000, 5000, 10000];

/** Settings from the stored text; anything missing, unknown or of the wrong kind takes its default. */
export function readSettings(raw: string | null): Settings {
  let v: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(raw ?? "{}");
    if (parsed && typeof parsed === "object") v = parsed;
  } catch {
    // unreadable text means defaults
  }
  const bool = (k: keyof Settings) => (typeof v[k] === "boolean" ? v[k] : DEFAULTS[k]) as boolean;
  const pick = <T,>(k: keyof Settings, allowed: number[]) => (allowed.includes(v[k] as number) ? v[k] : DEFAULTS[k]) as T;
  return {
    counts: bool("counts"),
    treeByDefault: bool("treeByDefault"),
    alwaysShowButtons: bool("alwaysShowButtons"),
    idleMinutes: pick("idleMinutes", IDLE),
    fetchMinutes: pick("fetchMinutes", FETCH),
    confirmClose: bool("confirmClose"),
    scrollback: pick("scrollback", SCROLLBACK),
  };
}

const listeners = new Set<() => void>();
let current = readSettings(typeof localStorage === "undefined" ? null : localStorage.getItem(KEY));

/** Changes some settings for every component and saves them. */
export function changeSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach((l) => l());
}

/** The settings as they are now, outside a component. */
export const settingsNow = (): Settings => current;

/** The settings and a function that changes some of them, shared by every component. */
export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const value = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
  );
  const change = useCallback(changeSettings, []);
  return [value, change];
}

/** The idle time older versions kept here, to copy once into the app's own settings (`prefsIdle` is theirs, 5 by
 * default); null when there is nothing to copy: already copied, the same value, or the app's value was changed. */
export function idleToCopy(prefsIdle: number, localIdle: number, copied: boolean): number | null {
  return !copied && prefsIdle === DEFAULTS.idleMinutes && localIdle !== prefsIdle ? localIdle : null;
}
