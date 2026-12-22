/** The Rust tracker's view of every repo-group worktree, shared by the whole page and kept current. */
import { useSyncExternalStore } from "react";
import * as api from "../api";
import type { WtView } from "../types";
import { spotWorktree } from "./repoGroup";

let views: WtView[] = [];
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const set = (next: WtView[]) => {
  views = next;
  listeners.forEach((l) => l());
};

let started = false;
/** Starts following the tracker: its current views, then every change. Calling it again does nothing. */
export function startTracker() {
  if (started) return;
  started = true;
  api.onTracker(set);
  api.trackerViews().then(set, () => {});
}

/** The tracker's views as last sent; empty until it answers. */
export const trackerNow = (): WtView[] => views;

/** The tracker's views; re-renders whenever they change. */
export function useTracker(): WtView[] {
  return useSyncExternalStore(subscribe, () => views);
}

/** True once the tracker has answered with at least one worktree. */
export function useTrackerReady(): boolean {
  return useSyncExternalStore(subscribe, () => views.length > 0);
}

/** The worktree a Changes spot of repository `repoPath` shows (see `spotWorktree`); re-renders only when it changes. */
export function useSpotWorktree(repoPath: string, picked: string | undefined, spot: boolean): string | undefined {
  return useSyncExternalStore(subscribe, () => (spot ? spotWorktree(views, repoPath, picked) : picked));
}
