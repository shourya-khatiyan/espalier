/** Which of the eight `--repo-N` colours a repository gets, so its cards keep one colour everywhere. */

/** A stable colour index 0..7 for a repository path: FNV-1a over the lower-cased path with `\` made `/`. */
export function repoColor(path: string): number {
  let h = 0x811c9dc5;
  for (const ch of path.toLowerCase().replace(/\\/g, "/")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % 8;
}
