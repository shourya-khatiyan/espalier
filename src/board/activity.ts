/** Which worktrees changed and then went quiet, for the "done?" badge and one notification per quiet spell. */
import { useSyncExternalStore } from "react";

export type Entry = { lastChange: number | null; seenAt: number | null; notified: boolean; name: string };

/** True once the last change is at least `quietMs` old and came after the user last looked. `quietMs` 0 means off. */
export function isIdle(entry: Pick<Entry, "lastChange" | "seenAt" | "notified">, now: number, quietMs: number): boolean {
  if (quietMs <= 0 || entry.lastChange === null) return false;
  if (entry.seenAt !== null && entry.seenAt >= entry.lastChange) return false;
  return now - entry.lastChange >= quietMs;
}

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
const entryOf = (worktree: string, name = "") => {
  let e = entries.get(worktree);
  if (!e) entries.set(worktree, (e = { lastChange: null, seenAt: null, notified: false, name }));
  if (name) e.name = name;
  return e;
};

/** The "looks done" alert for worktree `name` after `minutes` of quiet, worded like the tray's, or null while
 * alerts are paused (`pausedUntil` in ms since 1970) at `now`. */
export function doneAlert(name: string, minutes: number, pausedUntil: number | null, now: number): { title: string; body: string } | null {
  if (pausedUntil && pausedUntil > now) return null;
  return { title: `${name || "A worktree"} looks done`, body: `No changes for ${minutes} ${minutes === 1 ? "minute" : "minutes"}` };
}

export const activity = {
  /** Files in `worktree` changed at `now` (ms). `name` labels the notification, usually the branch. */
  changed(worktree: string, now: number, name?: string) {
    const e = entryOf(worktree, name);
    e.lastChange = now;
    e.notified = false;
    emit();
  },
  /** The user looked at the worktree, so it no longer waits. */
  seen(worktree: string): void {
    const e = entryOf(worktree);
    if (e.lastChange === null || (e.seenAt ?? -1) >= e.lastChange) return;
    e.seenAt = Date.now();
    emit();
  },
  /** Whether `worktree` is idle at `now` with alerts after `quietMs`. */
  idle(worktree: string, now: number, quietMs: number): boolean {
    const e = entries.get(worktree);
    return Boolean(e && isIdle(e, now, quietMs));
  },
  /** When files in `worktree` last changed (ms), or null when not seen since the app started. */
  lastChange(worktree: string): number | null {
    return entries.get(worktree)?.lastChange ?? null;
  },
  /** Re-checks every worktree; returns the ones that just became idle and marks them notified. Worktrees for which
   * `skip` is true (the tray notifies those) are marked but not returned. */
  tick(now: number, quietMs: number, skip: (worktree: string) => boolean = () => false): Entry[] {
    const fresh: Entry[] = [];
    for (const [path, e] of entries) {
      if (e.notified || !isIdle(e, now, quietMs)) continue;
      e.notified = true;
      if (!skip(path)) fresh.push(e);
    }
    emit();
    return fresh;
  },
};

/** Whether `worktree` is idle now, re-checked on every change and tick. */
export function useActivity(worktree: string | undefined, quietMs: number): { idle: boolean } {
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => version);
  return { idle: worktree ? activity.idle(worktree, Date.now(), quietMs) : false };
}
