/** Stepping between the files of a card in the diff panel. */

/** The file before (`-1`) or after (`1`) `current` in `files`; null at either end or when `current` is not listed. */
export function neighbour(files: string[], current: string, dir: 1 | -1): string | null {
  const at = files.indexOf(current);
  if (at < 0) return null;
  return files[at + dir] ?? null;
}

/** The file before (`-1`) or after (`1`) `current` in `files`, the card's list as it is now. When `current` has
 * left that list (it was staged, say), it steps from where `current` sat in `shown`, the list the panel opened with. */
export function liveNeighbour(files: string[], shown: string[], current: string, dir: 1 | -1): string | null {
  if (files.includes(current)) return neighbour(files, current, dir);
  const at = shown.indexOf(current);
  if (at < 0) return null;
  for (let i = at + dir; i >= 0 && i < shown.length; i += dir) if (files.includes(shown[i])) return shown[i];
  return null;
}
