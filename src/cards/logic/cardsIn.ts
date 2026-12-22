/** Which cards work inside a folder, so they can close before the folder goes away. */
import type { Card } from "../../types";

const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** The cards whose worktree, or (without one) whose folder, is `folder` or inside it. */
export function cardsIn(cards: Card[], folder: string): Card[] {
  const root = norm(folder);
  return cards.filter((c) => {
    const at = norm(c.worktree ?? c.repoPath);
    return at === root || at.startsWith(root + "/");
  });
}
