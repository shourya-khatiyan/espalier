/** Pure rules that keep cards and groups from covering each other: pushing aside, and finding room. */
import type { Rect } from "./guides";

export type Box = Rect & { id: string };
type Point = { x: number; y: number };

const hits = (a: Rect, b: Rect, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** New positions for boxes pushed out of the way. Boxes in `first` stay put and are settled first,
 * the rest follow top to bottom. A box that overlaps one already settled moves right or down,
 * whichever is shorter, to `gap` past it, and so on until it fits. Only moved boxes are returned. */
export function settle(boxes: Box[], first: string[], gap: number): Map<string, Point> {
  const rank = (b: Box) => (first.includes(b.id) ? first.indexOf(b.id) - first.length : 0);
  const order = [...boxes].sort((a, b) => rank(a) - rank(b) || a.y - b.y || a.x - b.x);
  const done: Box[] = [];
  const moved = new Map<string, Point>();
  for (const start of order) {
    const box = { ...start };
    // every step moves right or down, so this ends; the cap only guards against bad sizes
    for (let step = 0; step < 500; step++) {
      const p = done.find((d) => hits(box, d));
      if (!p) break;
      const dx = p.x + p.w + gap - box.x;
      const dy = p.y + p.h + gap - box.y;
      if (dx < dy) box.x += dx;
      else box.y += dy;
    }
    if (box.x !== start.x || box.y !== start.y) moved.set(box.id, { x: box.x, y: box.y });
    done.push(box);
  }
  return moved;
}

/** The free top-left closest to `near` for a box of `size`, `gap` clear of every box and not above
 * or left of `min`. Tries `near` and every mix of box edges (right of one box, below another). */
export function freeSpot(boxes: Rect[], size: { w: number; h: number }, near: Point, gap: number, min: Point = { x: -Infinity, y: -Infinity }): Point {
  const clamp = (p: Point) => ({ x: Math.max(min.x, p.x), y: Math.max(min.y, p.y) });
  // every mix of an edge to sit against: right of one box and below another is how gaps get used
  const xs = [near.x, ...boxes.flatMap((b) => [b.x, b.x + b.w + gap])];
  const ys = [near.y, ...boxes.flatMap((b) => [b.y, b.y + b.h + gap])];
  const tries = xs.flatMap((x) => ys.map((y) => ({ x, y })));
  const free = tries.map(clamp).filter((p) => !boxes.some((b) => hits({ ...p, ...size }, b, gap)));
  const dist = (p: Point) => Math.hypot(p.x - near.x, p.y - near.y);
  if (free.length) return free.reduce((best, p) => (dist(p) < dist(best) ? p : best));
  // nothing fits near: below everything
  return clamp({ x: near.x, y: Math.max(...boxes.map((b) => b.y + b.h)) + gap });
}
