import type { Card, Group, SavedBoards } from "../types";

/** What a first start looks like. */
export const EMPTY: SavedBoards = { current: "Board 1", boards: [{ name: "Board 1", cards: [] }] };

/** Saved data if it has the expected shape; a first start (null) gives one empty board; anything else gives null. */
export function readBoards(raw: unknown): SavedBoards | null {
  if (raw === null) return EMPTY;
  const data = raw as SavedBoards;
  const ok = data && typeof data.current === "string" && Array.isArray(data.boards) && data.boards.length > 0
    && data.boards.every((b) => typeof b.name === "string" && Array.isArray(b.cards));
  if (!ok) return null;
  const current = data.boards.some((b) => b.name === data.current) ? data.current : data.boards[0].name;
  return {
    current,
    boards: data.boards.map((b) => {
      const groups = (Array.isArray(b.groups) ? b.groups : []).filter(isGroup);
      // a card whose group is gone loads loose
      const cards = b.cards.filter(isCard).map(({ groupId, order, ...c }) =>
        groupId && groups.some((g) => g.id === groupId) ? { ...c, groupId, order } : c,
      );
      return { name: b.name, cards, groups };
    }),
  };
}

function isGroup(g: Group): boolean {
  return g && typeof g.id === "string" && typeof g.title === "string" && typeof g.collapsed === "boolean"
    && Number.isFinite(g.x) && Number.isFinite(g.y);
}

function isCard(c: Card): boolean {
  return c && typeof c.id === "string" && typeof c.kind === "string" && typeof c.repoPath === "string"
    && [c.x, c.y, c.w, c.h].every((n) => Number.isFinite(n));
}

/** A board name not used yet: `base` itself when free (a board named after its first repository), else like
 * "Board 3" or "ai 2". */
export function freeName(boards: SavedBoards, base = "Board"): string {
  const used = (name: string) => boards.boards.some((b) => b.name === name);
  if (base !== "Board" && !used(base)) return base;
  for (let i = base === "Board" ? boards.boards.length + 1 : 2; ; i++) {
    const name = `${base} ${i}`;
    if (!used(name)) return name;
  }
}

/** Why `name` cannot name a board (empty, or one of `taken`), or null when it can. */
export function boardNameError(name: string, taken: string[]): string | null {
  const n = name.trim();
  if (!n) return "Type a name";
  return taken.includes(n) ? `A board called "${n}" already exists` : null;
}
