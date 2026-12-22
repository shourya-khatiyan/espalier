/** What a card needs from the user, shown as a dot on its far-zoom icon and as header badges. */
import { useEffect, useSyncExternalStore } from "react";
import type { Card, CardKind, WtView } from "../types";

/** "conflict": files have merge conflicts; "done": an agent looks finished (quiet for a while); "changes": there
 * are uncommitted files. */
export type Needs = "done" | "changes" | "conflict" | null;

/** Only cards that watch a worktree can need anything; conflicts outrank a finished agent, which outranks changes. */
export function cardNeeds(kind: CardKind, info: { changed: number; idle: boolean; conflicts?: number }): Needs {
  if (kind !== "changes" && kind !== "worktrees") return null;
  return statePill({ conflicts: 0, ...info }).tone;
}

/** A card's state pill: its colour (`tone`, null shows none) and words. */
export type Pill = { tone: Exclude<Needs, null> | null; text: string };

/** The state pill in a card header: conflicts first, then a finished agent, then changed files. */
export function statePill(info: { changed: number; idle: boolean; conflicts: number }): Pill {
  if (info.conflicts > 0) return { tone: "conflict", text: `${info.conflicts} conflict${info.conflicts === 1 ? "" : "s"}` };
  if (info.idle) return { tone: "done", text: "Done?" };
  if (info.changed > 0) return { tone: "changes", text: `${info.changed} changed` };
  return { tone: null, text: "" };
}

/** The worktree (Changes) cards that need the user: conflicts first, then ones that look done. */
export function needYou(cards: Card[], needs: ReadonlyMap<string, Needs>): Card[] {
  const rank = (c: Card) => ({ conflict: 0, done: 1 } as Record<string, number>)[needs.get(c.id) ?? ""] ?? 9;
  return cards.filter((c) => c.kind === "changes" && rank(c) < 9).sort((a, b) => rank(a) - rank(b));
}

/** One chip of the "need you" strip: a repo-group worktree from the tracker (`worktree`), or a loose card (`cardId`). */
export type NeedItem = { key: string; label: string; tone: "conflict" | "done" | "new"; worktree?: string; cardId?: string };

/** The "need you" chips: loose cards with conflicts, then worktrees that look done, then new ones. Repo-group
 * worktrees come from the tracker `views`; a loose card adds its own only when the tracker does not show that worktree. */
export function needItems(views: WtView[], cards: Card[], needs: ReadonlyMap<string, Needs>): NeedItem[] {
  const folder = (path = "") => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
  const tracked = new Map<string, NeedItem>();
  for (const v of views) {
    if ((v.state === "done" || v.state === "new") && !tracked.has(v.path)) {
      tracked.set(v.path, { key: v.path, label: v.branch ?? folder(v.path), tone: v.state, worktree: v.path });
    }
  }
  const loose = needYou(cards, needs)
    .filter((c) => !tracked.has(c.worktree ?? ""))
    .map((c): NeedItem => ({ key: `card:${c.id}`, label: c.branch ?? folder(c.worktree), tone: needs.get(c.id) as "conflict" | "done", cardId: c.id }));
  const rank = { conflict: 0, done: 1, new: 2 };
  return [...loose, ...tracked.values()].sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** What each kind of card is called. */
export const KIND_NAME: Record<CardKind, string> = { changes: "Changes", diff: "Diff", graph: "History", pr: "Pull requests", worktrees: "Worktrees", terminal: "Terminal" };

/** The icon shown in a card's header for each kind. */
export const KIND_ICON: Record<CardKind, string> = {
  changes: "ci-source-control",
  graph: "ci-git-commit",
  pr: "oi-git-pull-request",
  worktrees: "ci-multiple-windows",
  diff: "ci-diff",
  terminal: "oi-terminal",
};


const needsById = new Map<string, Needs>();
const changedByWorktree: Record<string, number> = {};
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** Card `id` reports what it needs, for its far-zoom dot; cleared when the card goes away. */
export function useReportNeeds(id: string, needs: Needs) {
  useEffect(() => {
    needsById.set(id, needs);
    emit();
  }, [id, needs]);
  useEffect(() => () => void (needsById.delete(id), emit()), [id]);
}

/** A card reports how many files are changed in `worktree`, for group summaries. */
export function reportChanged(worktree: string, changed: number) {
  if (changedByWorktree[worktree] === changed) return;
  changedByWorktree[worktree] = changed;
  emit();
}

/** What card `id` last reported it needs. */
export function useNeeds(id: string): Needs {
  return useSyncExternalStore(subscribe, () => needsById.get(id) ?? null);
}

/** How many files are changed in `worktree`, as last reported; re-renders only when that number changes. */
export function useChanged(worktree: string | undefined): number | undefined {
  return useSyncExternalStore(subscribe, () => (worktree ? changedByWorktree[worktree] : undefined));
}

/** Every card's needs and every known changed count, re-read whenever one changes. */
export function useSignals(): { needs: ReadonlyMap<string, Needs>; changed: Readonly<Record<string, number>> } {
  useSyncExternalStore(subscribe, () => version);
  return { needs: needsById, changed: changedByWorktree };
}
