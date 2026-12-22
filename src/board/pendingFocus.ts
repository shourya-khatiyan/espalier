/** A worktree the tray or a notification asked to show, held until the board can show it. */
let wanted: string | null = null;

/** Asks to show `path` in its repo group; a later request replaces an earlier one. */
export function request(path: string) {
  wanted = path;
}

/** The worktree to show now, once: null while not `ready` (the board or the tracker not loaded yet) or when none is asked for. */
export function takeWhenReady(ready: boolean): string | null {
  if (!ready) return null;
  const path = wanted;
  wanted = null;
  return path;
}
