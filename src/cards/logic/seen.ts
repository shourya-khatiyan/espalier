import type { FileEntry } from "../../types";

/** Paths whose current fingerprint differs from the one recorded when the user last looked. */
export function unseen(seen: Record<string, string>, files: FileEntry[]): Set<string> {
  return new Set(files.filter((f) => seen[f.path] !== (f.fingerprint ?? "gone")).map((f) => f.path));
}

/** Records the current fingerprint of `files`; paths that are no longer changed are dropped. */
export function markSeen(seen: Record<string, string>, files: FileEntry[], keep: FileEntry[] = files): Record<string, string> {
  const next: Record<string, string> = {};
  for (const f of keep) if (seen[f.path] !== undefined) next[f.path] = seen[f.path];
  for (const f of files) next[f.path] = f.fingerprint ?? "gone";
  return next;
}
