/** What the merge box of a pull request says. */
import type { PrFiles } from "../../types";

export type MergeSummary = { tone: "ok" | "warn" | "bad"; title: string; detail: string };

/** The merge box text for a PR into `base`. The local trial merge decides conflicts, since it uses
 * the base branch as just fetched; GitHub's state explains what else holds the merge back. */
export function mergeSummary(f: Pick<PrFiles, "merge" | "mergeable" | "merge_state">, base: string): MergeSummary {
  const n = f.merge.conflicts.length;
  if (n > 0) return { tone: "bad", title: "This branch has conflicts that must be resolved", detail: `${n} file${n === 1 ? "" : "s"} conflict with ${base}.` };
  const title = "No conflicts with base branch";
  if (f.mergeable === "CONFLICTING") return { tone: "warn", title, detail: `GitHub still reports conflicts, but a merge with the latest ${base} has none. GitHub may still be updating.` };
  switch (f.merge_state) {
    case "BLOCKED": return { tone: "warn", title, detail: "Merging is blocked until required reviews or checks pass." };
    case "BEHIND": return { tone: "warn", title, detail: `This branch is behind ${base}.` };
    case "UNSTABLE": return { tone: "warn", title, detail: "Some checks are not passing." };
    case "DRAFT": return { tone: "warn", title, detail: "This pull request is still a draft." };
    case "CLEAN": case "HAS_HOOKS": return { tone: "ok", title, detail: "Merging can be performed automatically." };
    default: return { tone: "ok", title, detail: "GitHub is still checking." };
  }
}
