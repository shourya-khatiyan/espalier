/** When zoomed far out, cards fade into big name boxes between 56% and 50%. */

/** At or below this zoom only the name boxes show. */
export const FAR = 0.5;
/** At or above this zoom only the cards show. */
export const FADE = 0.56;
/** "Fit all" never zooms out past this, so cards stay readable; it pans instead. */
export const FIT_MIN = 0.75;

/** How far the fade has gone at `zoom`: 0 at 56% or more, 1 at 50% or less, linear between. */
export function farT(zoom: number): number {
  return Math.min(1, Math.max(0, (FADE - zoom) / (FADE - FAR)));
}

/** The zoom that fits content of `contentW` × `contentH` into a view of `viewW` × `viewH` with a 6% margin,
 * kept between 75% and 100%. */
export function fitZoom(contentW: number, viewW: number, contentH = 0, viewH = Infinity): number {
  const z = Math.min(viewW / Math.max(1, contentW), viewH / Math.max(1, contentH)) * 0.94;
  return Math.min(1, Math.max(FIT_MIN, z));
}
