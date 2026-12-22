/** Alignment guides while dragging a card: snap to other cards' edges and centres. */

export type Rect = { x: number; y: number; w: number; h: number };
export type Line = { x1: number; y1: number; x2: number; y2: number };

/** Left, centre and right of a box along one axis. */
const anchors = (start: number, size: number) => [start, start + size / 2, start + size];

/** The smallest shift (within `threshold`) that puts one of the moving box's anchors on one of another box's. */
function nearest(moving: number[], others: { box: Rect; at: number[] }[], threshold: number) {
  let best: { shift: number; at: number; box: Rect } | null = null;
  for (const o of others) {
    for (const m of moving) {
      for (const a of o.at) {
        const shift = a - m;
        if (Math.abs(shift) <= threshold && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, at: a, box: o.box };
      }
    }
  }
  return best;
}

/** Where to snap `moving` (new x and y, or null to leave it) and the guide lines to draw, in board units. */
export function guides(moving: Rect, others: Rect[], threshold = 6): { x: number | null; y: number | null; lines: Line[] } {
  const vx = nearest(anchors(moving.x, moving.w), others.map((box) => ({ box, at: anchors(box.x, box.w) })), threshold);
  const vy = nearest(anchors(moving.y, moving.h), others.map((box) => ({ box, at: anchors(box.y, box.h) })), threshold);
  const lines: Line[] = [];
  const x = vx ? moving.x + vx.shift : null;
  const y = vy ? moving.y + vy.shift : null;
  const top = y ?? moving.y;
  const left = x ?? moving.x;
  if (vx) lines.push({ x1: vx.at, y1: Math.min(vx.box.y, top), x2: vx.at, y2: Math.max(vx.box.y + vx.box.h, top + moving.h) });
  if (vy) lines.push({ x1: Math.min(vy.box.x, left), y1: vy.at, x2: Math.max(vy.box.x + vy.box.w, left + moving.w), y2: vy.at });
  return { x, y, lines };
}
