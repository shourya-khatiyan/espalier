/** Settings the Rust side keeps (tray, login start, hotkey, alert pause, idle time), shared by the page. */
import { useSyncExternalStore } from "react";
import * as api from "../api";
import type { Prefs } from "../types";
import { changeSettings, idleToCopy, settingsNow, type Settings } from "./settings";

let prefs: Prefs | null = null;
const listeners = new Set<() => void>();
const set = (p: Prefs) => {
  prefs = p;
  // loose cards read the idle time from the page's settings
  if (settingsNow().idleMinutes !== p.idle_minutes) changeSettings({ idleMinutes: p.idle_minutes as Settings["idleMinutes"] });
  listeners.forEach((l) => l());
};

/** Set once the idle time kept by older versions in the page was copied to the app's settings. */
const MOVED = "espalier.idleMoved";

/** Reads the prefs; the first time, copies the idle time older versions kept in the page. Errors are ignored. */
export async function loadPrefs() {
  try {
    let p = await api.getPrefs();
    const copy = idleToCopy(p.idle_minutes, settingsNow().idleMinutes, localStorage.getItem(MOVED) !== null);
    if (copy !== null) p = await api.setPrefs({ idle_minutes: copy });
    localStorage.setItem(MOVED, "1");
    set(p);
  } catch {
    // without the Rust side (tests, a broken store) the page keeps its own settings
  }
}

/** Changes some prefs and returns them all; rejects with the reason (a hotkey in use, say). */
export async function changePrefs(patch: Partial<Prefs>): Promise<Prefs> {
  const p = await api.setPrefs(patch);
  set(p);
  return p;
}

/** The prefs as last read, outside a component; null until loaded. */
export const prefsNow = (): Prefs | null => prefs;

/** Marks one-time tip `id` as seen, so it never shows again. */
export function markTip(id: string) {
  const seen = prefs?.tips_seen ?? [];
  if (prefs && !seen.includes(id)) void changePrefs({ tips_seen: [...seen, id] }).catch(() => {});
}

/** The prefs, or null until they are loaded. */
export function usePrefs(): Prefs | null {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => prefs);
}
