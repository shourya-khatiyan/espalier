import type { Card } from "../types";

export const GRID = 16;

const up = (n: number) => Math.ceil(n / GRID) * GRID;

/** Anything tidy can line up: a card, or a group's box. */
type Box = Pick<Card, "id" | "x" | "y" | "w" | "h"> & Partial<Pick<Card, "kind" | "source">>;

/** Lines boxes up left to right in rows, keeping each diff right after its source. Returns new boxes. */
export function tidy<T extends Box>(cards: T[], viewportWidth: number): T[] {
  const byPosition = [...cards].sort((a, b) => a.x - b.x || a.y - b.y);
  const isFollower = (c: T) => c.kind === "diff" && cards.some((o) => o.id === c.source);
  const ordered = byPosition
    .filter((c) => !isFollower(c))
    .flatMap((c) => [c, ...byPosition.filter((d) => isFollower(d) && d.source === c.id)]);

  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return ordered.map((c) => {
    // a follower never wraps, so it stays beside its source
    if (x > 0 && x + c.w > viewportWidth && !isFollower(c)) {
      x = 0;
      y += rowHeight + GRID;
      rowHeight = 0;
    }
    const placed = { ...c, x, y };
    x += up(c.w) + GRID;
    rowHeight = Math.max(rowHeight, up(c.h));
    return placed;
  });
}
