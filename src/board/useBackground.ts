/** Work the board does on its own: idle alerts and fetching remotes on a timer. */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import * as api from "../api";
import { activity, doneAlert } from "./activity";
import { prefsNow } from "./prefs";
import { useSettings } from "./settings";
import { trackerNow } from "./tracker";

const TICK_MS = 15_000;

/** Last background fetch error per repository, shown as a muted line in the Worktrees card. */
const fetchErrors = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;
const setFetchError = (repo: string, text: string | null) => {
  if ((fetchErrors.get(repo) ?? null) === text) return;
  if (text === null) fetchErrors.delete(repo);
  else fetchErrors.set(repo, text);
  version++;
  listeners.forEach((l) => l());
};

/** The last background fetch error of `repo`, or null. */
export function useFetchError(repo: string): string | null {
  useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => version);
  return fetchErrors.get(repo) ?? null;
}

/** Sends one notification; asks for permission the first time. Failures are ignored. */
async function notify({ title, body }: { title: string; body: string }) {
  try {
    let granted = await isPermissionGranted();
    if (!granted) granted = (await requestPermission()) === "granted";
    if (granted) sendNotification({ title, body });
  } catch {
    // a missing notification service must not break the board
  }
}

/** Runs the idle check every 15 seconds and fetches each repository in `repos` every `fetchMinutes`,
 * one at a time, never two fetches of one repository at once. */
/** One background fetch run at a time for the whole app, and when the last one ended. */
let fetching = false;
let lastFetch = Date.now();
/** How often the fetch timer checks whether a run is due. */
const FETCH_CHECK_MS = 30_000;

export function useBackground(repos: string[]) {
  const [{ idleMinutes, fetchMinutes }] = useSettings();

  useEffect(() => {
    const quiet = idleMinutes * 60_000;
    const timer = setInterval(() => {
      // the tray sends its own "looks done" for repo-group worktrees
      for (const e of activity.tick(Date.now(), quiet, (path) => trackerNow().some((v) => v.path === path))) {
        const alert = doneAlert(e.name, idleMinutes, prefsNow()?.paused_until ?? null, Date.now());
        if (alert) void notify(alert);
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [idleMinutes]);

  // the timer reads the current list, so adding or closing cards does not restart the wait
  const list = useRef<string[]>([]);
  list.current = [...new Set(repos)];
  useEffect(() => {
    if (!fetchMinutes) return;
    const every = fetchMinutes * 60_000;
    const timer = setInterval(async () => {
      if (fetching || Date.now() - lastFetch < every) return;
      fetching = true;
      try {
        for (const repo of list.current) {
          await api.fetchRemotes(repo).then(
            () => setFetchError(repo, null),
            (e) => setFetchError(repo, `Background fetch failed: ${api.errorText(e)}`),
          );
        }
      } finally {
        fetching = false;
        lastFetch = Date.now();
      }
    }, FETCH_CHECK_MS);
    return () => clearInterval(timer);
  }, [fetchMinutes]);
}
