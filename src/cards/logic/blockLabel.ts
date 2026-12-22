/** Short names for diff blocks, counting only the lines that changed. */
import type { Hunk } from "../../types";

const range = (a: number, b: number) => (a === b ? `line ${a}` : `lines ${a}–${b}`);

/** "Line 12" or "Lines 12–19" for the changed lines of `hunk`, in new-file numbers.
 * The hunk's context lines are trimmed by comparing `oldLines` and `newLines`, the two whole files split into lines.
 * A block that only removes lines is named with old-file numbers: "Removed lines 10–11". */
export function blockLabel(hunk: Hunk, oldLines: string[], newLines: string[]): string {
  // git numbers an empty side from the line before it, so a range of 0 lines starts one later
  let o = hunk.old_lines ? hunk.old_start : hunk.old_start + 1;
  let n = hunk.new_lines ? hunk.new_start : hunk.new_start + 1;
  let oEnd = o + hunk.old_lines - 1;
  let nEnd = n + hunk.new_lines - 1;
  while (o <= oEnd && n <= nEnd && oldLines[o - 1] === newLines[n - 1]) (o++, n++);
  while (oEnd >= o && nEnd >= n && oldLines[oEnd - 1] === newLines[nEnd - 1]) (oEnd--, nEnd--);
  const text = nEnd >= n ? range(n, nEnd) : `removed ${range(o, Math.max(o, oEnd))}`;
  return text[0].toUpperCase() + text.slice(1);
}
