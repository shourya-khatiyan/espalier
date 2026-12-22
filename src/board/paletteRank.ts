/** Ranking and labels for the Ctrl+K palette. */
import type { Card } from "../types";
import { KIND_NAME } from "./needs";

export type PaletteItem = {
  id: string;
  group: "Repos" | "Cards" | "Worktrees" | "Commands" | "Boards";
  label: string;
  detail?: string;
  icon: string;
  /** a git action (fetch, pull, push): shown only once something is typed */
  git?: boolean;
  run: () => void;
};

/** A card as the palette names it: "branch · repo" for a worktree's card (its folder when the branch is not known
 * yet), "Kind · repo" for the rest. */
export function cardLabel(c: Card): string {
  const here = c.kind === "changes" ? (c.branch ?? c.worktree?.replace(/[\\/]+$/, "").split(/[\\/]/).pop()) : undefined;
  return `${here ?? KIND_NAME[c.kind]} · ${c.repoName}`;
}

/** 3 when a word of `text` starts with `q`, 2 when `q` is inside it, 1 when its letters appear in order, else 0. */
function score(text: string, q: string): number {
  const t = text.toLowerCase();
  if (t.split(/[\s/\\_.\-·]+/).some((w) => w.startsWith(q))) return 3;
  if (t.includes(q)) return 2;
  let i = 0;
  for (const ch of t) if (ch === q[i]) i++;
  return i === q.length ? 1 : 0;
}

/** Items matching `query`, best first; ties keep their order. A leading ">" shows only commands. */
export function rankPalette(query: string, items: PaletteItem[]): PaletteItem[] {
  let q = query.trim().toLowerCase();
  let pool = items;
  if (q.startsWith(">")) {
    q = q.slice(1).trim();
    pool = items.filter((i) => i.group === "Commands");
  }
  if (!q) return pool.filter((i) => !i.git);
  return pool
    .map((item, at) => ({ item, at, s: Math.max(score(item.label, q), score(item.detail ?? "", q) - 1) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || a.at - b.at)
    .map((r) => r.item);
}
