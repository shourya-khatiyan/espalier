import { createContext, useContext } from "react";
import type { Card, DiffTarget, Group } from "../types";

export type BoardActions = {
  addCard: (card: Omit<Card, "id" | "x" | "y" | "w" | "h">) => void;
  /** Adds the card beside card `from` (into its group, if it has one), or, when a card of the same kind for
   * the same worktree is already on the board, centres and flashes it. */
  openCard: (card: Omit<Card, "id" | "x" | "y" | "w" | "h">, from?: string) => void;
  removeCard: (id: string) => void;
  /** Centres card `id` in the view and flashes its frame for 600 ms, to show where it is. */
  pulse: (id: string) => void;
  /** Closes cards the user asked to close: asks first unless turned off, and can be undone. */
  closeCards: (ids: string[]) => void;
  updateCard: (id: string, patch: Partial<Card>) => void;
  /** Pins a diff as a card beside the card `fromId`; a second pin from the same card reuses its Diff card. */
  pinDiff: (fromId: string, target: DiffTarget) => void;
  /** The theme on screen, for parts that draw their own colours (the diff editor). */
  theme: "dark" | "light";
  /** Groups on the board with the name shown for each, and the repository when all their cards share one. */
  groups: { id: string; name: string; repoPath?: string; repo?: boolean }[];
  /** The group card `id` is in, if any. */
  groupOf: (id: string) => string | undefined;
  /** Moves a card into a group (into its free space), into a new group, or out of its group (`null`). */
  moveToGroup: (id: string, group: string | "new" | null) => void;
  /** Sizes groups again and pushes aside what card or group `anchor` now covers, after it was resized. */
  relayout: (anchor?: string) => void;
  addGroup: () => void;
  updateGroup: (id: string, patch: Partial<Group>) => void;
  /** Frees the group's cards where they are and removes the group. */
  ungroup: (id: string) => void;
  /** Closes every card in the group and the group itself, after asking. */
  closeGroup: (id: string) => void;
  /** Opens the Add card dialog, set up to add into `group`. */
  showAddCard: (group?: string) => void;
  /** Opens the repo group of the repository at `path` (any folder in it): jumps to it when a board has one, shows
   * the offer on a plain group that could become one, else makes it on this board. */
  openRepoGroup: (path: string) => Promise<void>;
  /** Shows `worktree` in the Changes spot of the repo group card `from` is in, as the user's pick. False when that
   * card is not in a repo group with a spot. */
  pickWorktree: (from: string, worktree: string) => boolean;
  /** Shows `worktree` in the Changes spot of its repo group (switching board if needed) without counting it as seen;
   * a worktree in no repo group flashes its Changes card, if any. */
  focusWorktree: (worktree: string) => void;
  /** The user interacted with `worktree`: it stops being "done?" or "new". */
  markSeen: (worktree: string) => void;
  /** Copies the spot card `id` out as its own Changes card beside the group, and frees the spot. */
  pinSpot: (id: string) => void;
  /** Puts a repo group's cards back in their slots, adding any the user closed. */
  resetLayout: (group: string) => void;
  /** Lays a repo group's slots out again for its new size. */
  resizeRepoGroup: (group: string, size: { w: number; h: number }) => void;
  /** Turns a plain group with a Worktrees card into that repository's repo group, as one undoable step. */
  convertGroup: (group: string) => Promise<void>;
  /** Marks a repo group whose folder is gone (or found again). */
  setMissing: (group: string, missing: boolean) => void;
};

export const BoardContext = createContext<BoardActions | null>(null);

export function useBoard(): BoardActions {
  return useContext(BoardContext)!;
}
