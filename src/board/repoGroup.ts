/** Pure rules for repo groups: a group bound to one repository whose cards sit in fixed slots
 * (Worktrees, one Changes spot, Pull requests, and a Terminal along the bottom). */
import type { Card, Group, SavedBoards, WtView } from "../types";
import { GROUP_GAP, GROUP_HEADER, GROUP_PAD } from "./groups";
import type { Rect } from "./guides";

/** The four places in a repo group. */
export type Slot = "worktrees" | "changes" | "pr" | "terminal";

/** The smallest size each slot gets; the group grows rather than squeeze a slot below it. */
export const SLOT_MIN: Record<Slot, { w: number; h: number }> = {
  worktrees: { w: 300, h: 260 },
  changes: { w: 340, h: 260 },
  pr: { w: 300, h: 260 },
  terminal: { w: 600, h: 160 },
};

/** The largest size a new repo group starts at. */
const REPO_GROUP_SIZE = { w: 1400, h: 900 };

/** The size for a new or reset repo group: 1400 × 900, or less so all of it fits a canvas of `view` at 100% zoom
 * with a small margin. */
export const repoGroupSize = (view?: { width: number; height: number }) => (view
  ? { w: Math.min(REPO_GROUP_SIZE.w, Math.floor(view.width * 0.94)), h: Math.min(REPO_GROUP_SIZE.h, Math.floor(view.height * 0.94)) }
  : REPO_GROUP_SIZE);

/** Layout A for a group of `size`: a top row (62% of the inner height) split 28% / 42% / 30% into Worktrees,
 * Changes and Pull requests, and the Terminal across the whole bottom row. Positions are relative to the group;
 * no slot goes below `SLOT_MIN`, so the slots can need more room than `size`. */
export function layoutRepoGroup(size: { w: number; h: number }): Record<Slot, Rect> {
  const innerW = size.w - 2 * GROUP_PAD;
  const innerH = size.h - GROUP_HEADER - 2 * GROUP_PAD;
  const rowW = innerW - 2 * GROUP_GAP;
  const ww = Math.max(SLOT_MIN.worktrees.w, Math.round(rowW * 0.28));
  const cw = Math.max(SLOT_MIN.changes.w, Math.round(rowW * 0.42));
  let pw = Math.max(SLOT_MIN.pr.w, rowW - Math.round(rowW * 0.28) - Math.round(rowW * 0.42));
  // the bottom row is as wide as the top row; a wide terminal minimum widens the last top slot
  const span = Math.max(ww + cw + pw + 2 * GROUP_GAP, SLOT_MIN.terminal.w);
  pw = span - ww - cw - 2 * GROUP_GAP;
  const topH = Math.max(SLOT_MIN.worktrees.h, SLOT_MIN.changes.h, SLOT_MIN.pr.h, Math.round((innerH - GROUP_GAP) * 0.62));
  const botH = Math.max(SLOT_MIN.terminal.h, innerH - GROUP_GAP - topH);
  const x = GROUP_PAD;
  const y = GROUP_HEADER + GROUP_PAD;
  return {
    worktrees: { x, y, w: ww, h: topH },
    changes: { x: x + ww + GROUP_GAP, y, w: cw, h: topH },
    pr: { x: x + ww + cw + 2 * GROUP_GAP, y, w: pw, h: topH },
    terminal: { x, y: y + topH + GROUP_GAP, w: span, h: botH },
  };
}

/** The slot a card fills in a repo group, or null for kinds that have none (History, Diff). */
export function slotOf(card: Card): Slot | null {
  return card.kind === "worktrees" || card.kind === "changes" || card.kind === "pr" || card.kind === "terminal" ? card.kind : null;
}

/** The repo group for `repoPath`: on board `current` when it has one, else on the first board that does. */
export function findRepoGroup(boards: SavedBoards, repoPath: string, current: string): { board: string; groupId: string } | null {
  const ordered = [...boards.boards.filter((b) => b.name === current), ...boards.boards.filter((b) => b.name !== current)];
  for (const b of ordered) {
    const g = (b.groups ?? []).find((x) => x.repo?.path === repoPath);
    if (g) return { board: b.name, groupId: g.id };
  }
  return null;
}

/** The board and group to show a worktree on: the one on board `current` when there is one, else the first.
 * `boards` are [board, group] pairs and must not be empty. */
export function pickBoard(boards: [string, string][], current: string): [string, string] {
  return boards.find(([b]) => b === current) ?? boards[0];
}

/** The repository a plain group could become a repo group for: the one of its Worktrees card. Null for a repo
 * group already, or a group without a Worktrees card. `cards` are the group's cards. */
export function convertible(group: Group, cards: Card[]): string | null {
  if (group.repo) return null;
  return cards.find((c) => c.kind === "worktrees")?.repoPath ?? null;
}

/** The worktree a repo group's Changes spot shows: the one the user picked (while it still exists), else one
 * that looks done, else a new one, else the main folder (`groupRepo`). It only reads; nothing counts as seen. */
export function spotWorktree(views: WtView[], groupRepo: string, picked?: string): string {
  const mine = views.filter((v) => v.repo_path === groupRepo);
  // before the tracker has answered, keep the pick
  if (picked && (!mine.length || mine.some((v) => v.path === picked))) return picked;
  return (mine.find((v) => v.state === "done") ?? mine.find((v) => v.state === "new"))?.path ?? groupRepo;
}

type NewCard = Omit<Card, "id">;

/** The four cards of a new repo group `groupId` for repository `repo` (its main folder is `repo.path`), placed
 * by `layoutRepoGroup(size)`. */
export function repoGroupCards(repo: { id: string; name: string; path: string }, groupId: string, size = REPO_GROUP_SIZE): NewCard[] {
  const slots = layoutRepoGroup(size);
  const base = { repoId: repo.id, repoName: repo.name, repoPath: repo.path, groupId };
  return [
    { ...base, kind: "worktrees", ...slots.worktrees, order: 0 },
    { ...base, kind: "changes", spot: true, ...slots.changes, order: 1 },
    { ...base, kind: "pr", ...slots.pr, order: 2 },
    { ...base, kind: "terminal", ...slots.terminal, order: 3 },
  ];
}

/** Which slots of a repo group are missing from its `cards`. */
export function missingSlots(cards: Card[]): Slot[] {
  const have = new Set(cards.map(slotOf));
  return (["worktrees", "changes", "pr", "terminal"] as Slot[]).filter((s) => !have.has(s));
}

const RECENT_REPOS = "espalier.recentRepos";
/** Folders picked in the Add card dialog before repo groups existed; the first list of recent repos. */
const OLD_RECENT = "espalier.recentFolders";

/** Repositories opened as repo groups (their main folders), newest first, at most six. */
export function recentRepos(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_REPOS) ?? localStorage.getItem(OLD_RECENT) ?? "[]");
    return Array.isArray(list) ? list.filter((f): f is string => typeof f === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

/** Puts `path` first in the recent repos. */
export const rememberRepo = (path: string) =>
  localStorage.setItem(RECENT_REPOS, JSON.stringify([path, ...recentRepos().filter((p) => p !== path)].slice(0, 6)));

/** A folder's last part, as a repository's short name. */
export const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
