/** One-time tips for beginners: which one to show now, at most one at a time. "tray" is shown on the first close. */

/** A tip id, as saved in `Prefs.tips_seen`. */
export type Tip = "palette" | "click-worktree";

/** The tip to show: Ctrl+K on a first launch, then "click a worktree" once a repo group is on the board; null when
 * none is due or all were seen. */
export function nextTip(seen: string[], context: { firstLaunch: boolean; hasRepoGroup: boolean }): Tip | null {
  if (!seen.includes("palette")) return context.firstLaunch ? "palette" : null;
  if (!seen.includes("click-worktree") && context.hasRepoGroup) return "click-worktree";
  return null;
}
