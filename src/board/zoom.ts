/** Pure maths for canvas zoom: the view moves so the point under the pointer stays put. */

export type View = { x: number; y: number; zoom: number };
type Point = { x: number; y: number };

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 2;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The view at `nextZoom` (clamped to 20%–200%) with the board point under screen `point` unchanged. */
export function zoomAround(v: View, nextZoom: number, point: Point): View {
  const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
  const k = zoom / v.zoom;
  return { x: point.x - (point.x - v.x) * k, y: point.y - (point.y - v.y) * k, zoom };
}

/** Zoom for one wheel or pinch event; a mouse notch (deltaY 100) is about 14%. */
export function wheelZoom(v: View, deltaY: number, point: Point): View {
  return zoomAround(v, v.zoom * Math.exp(-clamp(deltaY, -50, 50) * 0.003), point);
}

/** The zooms the zoom buttons and keys move between. */
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2];
const EPS = 0.01;

/** The next preset step in (`1`) or out (`-1`) from `z`; past the last step `z` stays where it is. */
export function stepZoom(z: number, dir: 1 | -1): number {
  if (dir === 1) return ZOOM_STEPS.find((s) => s > z + EPS) ?? Math.max(z, ZOOM_STEPS[ZOOM_STEPS.length - 1]);
  return [...ZOOM_STEPS].reverse().find((s) => s < z - EPS) ?? Math.min(z, ZOOM_STEPS[0]);
}

/** Whether `z` is at (or past) the smallest or largest step, so that zoom button has nothing to do. */
export function atLimit(z: number): { min: boolean; max: boolean } {
  return { min: z <= ZOOM_STEPS[0] + EPS, max: z >= ZOOM_STEPS[ZOOM_STEPS.length - 1] - EPS };
}

/** The share (0 to 1) of the cards' area `bounds` that view `v` shows in a pane of `size`; 1 when there are no cards. */
export function visibleShare(v: View, size: { width: number; height: number }, bounds: { x: number; y: number; width: number; height: number }): number {
  if (bounds.width <= 0 || bounds.height <= 0) return 1;
  // the pane in board units
  const left = -v.x / v.zoom, top = -v.y / v.zoom;
  const right = left + size.width / v.zoom, bottom = top + size.height / v.zoom;
  const w = Math.max(0, Math.min(right, bounds.x + bounds.width) - Math.max(left, bounds.x));
  const h = Math.max(0, Math.min(bottom, bounds.y + bounds.height) - Math.max(top, bounds.y));
  return (w * h) / (bounds.width * bounds.height);
}

/** Grid spacing in board units: doubles until the dots are at least 12px apart on screen. */
export function gridGap(zoom: number, base = 16): number {
  let gap = base;
  while (gap * zoom < 12) gap *= 2;
  return gap;
}
