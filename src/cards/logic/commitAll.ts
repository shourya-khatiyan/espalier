import type { RepoStatus } from "../../types";

/**
 * The files "commit all" may stage: exactly the changes the user was shown, never what appeared since.
 * Returns a reason instead while merge conflicts are open, because staging would mark them resolved.
 */
export function commitAllPaths(s: RepoStatus): string[] | string {
  if (s.conflicts.length > 0) return "Resolve the merge conflicts and stage the files first.";
  return s.changes.map((f) => f.path);
}
