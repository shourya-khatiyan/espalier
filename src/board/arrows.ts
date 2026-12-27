/** Geometry for the arrows that point to a card opened off screen. Rectangles are in screen pixels
 * relative to the canvas pane. */
type Rect = { x: number; y: number; w: number; h: number };
type Pane = { w: number; h: number };

/** How much of the card (0 to 1) is inside the pane. */
export function visibleShare(r: Rect, pane: Pane): number {
  const w = Math.max(0, Math.min(r.x + r.w, pane.w) - Math.max(r.x, 0));
  const h = Math.max(0, Math.min(r.y + r.h, pane.h) - Math.max(r.y, 0));
  return r.w * r.h > 0 ? (w * h) / (r.w * r.h) : 0;
}

/** True when the board rectangle `r` is in the pane or within `margin` screen pixels of it, with the
 * board at `transform` ([x, y, zoom]). False while the pane has no size yet. */
export function isNear(r: Rect, [tx, ty, zoom]: readonly [number, number, number], pane: Pane, margin = 200): boolean {
  if (!pane.w || !pane.h) return false;
  const x = r.x * zoom + tx;
  const y = r.y * zoom + ty;
  return x < pane.w + margin && y < pane.h + margin && x + r.w * zoom > -margin && y + r.h * zoom > -margin;
}

/** Where the line from the pane's centre to the card's centre leaves the pane, `inset` pixels in,
 * and the line's angle in degrees (0 points right, 90 down). */
export function edgePoint(r: Rect, pane: Pane, inset: number): { x: number; y: number; angle: number } {
  const cx = pane.w / 2;
  const cy = pane.h / 2;
  const dx = r.x + r.w / 2 - cx;
  const dy = r.y + r.h / 2 - cy;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  // scale the direction until it touches the inset box
  const sx = dx ? (cx - inset) / Math.abs(dx) : Infinity;
  const sy = dy ? (cy - inset) / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s, angle };
}
