/** How long ago a moment was, as "2h" or "2 hours ago". */

const UNITS: [number, string, string][] = [
  [365 * 86400, "y", "year"],
  [30 * 86400, "mo", "month"],
  [7 * 86400, "w", "week"],
  [86400, "d", "day"],
  [3600, "h", "hour"],
  [60, "m", "minute"],
];

/** `time` and `now` are in seconds. Under a minute, and any future time, is "now" (short) or "just now" (long). */
export function ago(time: number, now: number, form: "short" | "long"): string {
  const gone = now - time;
  for (const [size, short, long] of UNITS) {
    if (gone >= size) {
      const n = Math.floor(gone / size);
      return form === "short" ? `${n}${short}` : `${n} ${long}${n === 1 ? "" : "s"} ago`;
    }
  }
  return form === "short" ? "now" : "just now";
}
