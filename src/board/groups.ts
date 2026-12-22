/** Pure rules for groups: the first row layout of a group's cards, and grouping by repository. */
import type { Card, Group } from "../types";

type Size = { w: number; h: number };
type Point = { x: number; y: number };

export const GROUP_GAP = 16;
export const GROUP_PAD = 16;
export const GROUP_HEADER = 36;
/** Size of a group with no cards. */
export const EMPTY_GROUP = { w: 360, h: 180 };

/** Places cards in rows, left to right in order, wrapping before `width`. */
function flow(sizes: Size[], width: number, gap: number, pad: number, header: number) {
  const positions: Point[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  let maxW = 0;
  for (const s of sizes) {
    if (x > 0 && x + s.w > width) {
      y += rowH + gap;
      x = 0;
      rowH = 0;
    }
    positions.push({ x: pad + x, y: header + pad + y });
    maxW = Math.max(maxW, x + s.w);
    x += s.w + gap;
    rowH = Math.max(rowH, s.h);
  }
  return { positions, w: maxW + 2 * pad, h: header + pad + y + rowH + pad };
}

/** Lays out cards in order inside a group. Tries each row width that ends on a card edge and keeps
 * the one whose box is closest to a square (the narrower one on a tie). Positions are relative to the group. */
export function layoutGroup(sizes: Size[], gap = GROUP_GAP, pad = GROUP_PAD, header = GROUP_HEADER) {
  // an empty group still needs room for its header and a drop area
  if (!sizes.length) return { positions: [], w: EMPTY_GROUP.w, h: EMPTY_GROUP.h };
  let best = flow(sizes, 0, gap, pad, header);
  let bestRatio = Infinity;
  let width = -gap;
  for (const s of sizes) {
    width += s.w + gap;
    const tried = flow(sizes, width, gap, pad, header);
    const ratio = Math.max(tried.w, tried.h) / Math.min(tried.w, tried.h);
    if (ratio < bestRatio) {
      best = tried;
      bestRatio = ratio;
    }
  }
  return best;
}

/** Puts every loose card into one new group per repository; cards already in a group stay put. */
export function groupByRepo(cards: Card[], groups: Group[]): { cards: Card[]; groups: Group[] } {
  const known = new Set(groups.map((g) => g.id));
  const loose = cards.filter((c) => !c.groupId || !known.has(c.groupId));
  const made: Group[] = [];
  const placed = new Map<string, Partial<Card>>();
  for (const repoId of [...new Set(loose.map((c) => c.repoId))]) {
    const mine = loose.filter((c) => c.repoId === repoId).sort((a, b) => a.y - b.y || a.x - b.x);
    const group: Group = {
      id: crypto.randomUUID(),
      title: "",
      color: null,
      collapsed: false,
      x: Math.min(...mine.map((c) => c.x)),
      y: Math.min(...mine.map((c) => c.y)),
    };
    made.push(group);
    mine.forEach((c, order) => placed.set(c.id, { groupId: group.id, order }));
  }
  return { cards: cards.map((c) => (placed.has(c.id) ? { ...c, ...placed.get(c.id) } : c)), groups: [...groups, ...made] };
}

/** The name a group shows: its title, else the repository all its cards share, else "Group". */
export function groupName(group: Group, cards: Card[]): string {
  if (group.title) return group.title;
  const repos = [...new Set(cards.map((c) => c.repoName))];
  return repos.length === 1 ? repos[0] : "Group";
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "5 worktrees · 12 changed" for the worktrees the cards show, or "3 cards" when none do. */
export function groupSummary(cards: Card[], changedByWorktree: Record<string, number>): string {
  const worktrees = [...new Set(cards.map((c) => c.worktree).filter((w): w is string => Boolean(w)))];
  const changed = worktrees.reduce((sum, w) => sum + (changedByWorktree[w] ?? 0), 0);
  const parts = [worktrees.length ? plural(worktrees.length, "worktree") : plural(cards.length, "card")];
  if (changed > 0) parts.push(`${changed} changed`);
  return parts.join(" · ");
}
