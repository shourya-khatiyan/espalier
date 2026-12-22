/** Turns git's output into one plain sentence for a toast, and a git failure into a next step. */
import type { AppError } from "../types";

/** The git actions whose results get a summary toast. */
export type SummaryAction = "push" | "pull" | "fetch" | "sync" | "commit" | "stash" | "discard" | "switch" | "worktree";

const UP_TO_DATE = /Already up to date|Everything up-to-date/;

/** One short sentence for what `action` did, read from git's `output` (stdout, and stderr when present).
 * `branch` names the branch when the output does not. */
export function summarize(action: SummaryAction, output: string, branch?: string): string {
  const changed = output.match(/^ (\d+ files? changed)/m)?.[1];
  switch (action) {
    case "push": {
      if (UP_TO_DATE.test(output)) return "Already up to date";
      const to = output.match(/->\s+(\S+)/)?.[1] ?? output.match(/set up to track '(?:origin\/)?([^']+)'/)?.[1] ?? branch;
      return to ? `Pushed to origin/${to}` : "Pushed";
    }
    case "pull":
      if (UP_TO_DATE.test(output) && !changed) return "Already up to date";
      return `Pulled${branch ? ` into ${branch}` : ""}${changed ? `: ${changed}` : ""}`;
    case "fetch":
      return "Fetched";
    case "sync":
      // only git's own push line proves nothing moved; push's stdout alone is empty either way
      return /Everything up-to-date/.test(output) && !/Fast-forward|Successfully rebased/.test(output) ? "Already up to date" : `Synced${branch ? ` ${branch}` : ""}`;
    case "commit":
      return branch ? `Committed to ${branch}` : "Committed";
    case "stash":
      return "Stashed";
    case "discard":
      return "Discarded";
    case "switch":
      return branch ? `Switched to ${branch}` : "Switched branch";
    case "worktree":
      return "Worktree updated";
  }
}

/** A plain next step for a failed git action, or "See details" when the failure is not a known one. */
export function nextStep(error: AppError | string): string {
  const text = typeof error === "string" ? error : String((error.detail as { stderr?: string } | undefined)?.stderr ?? error.detail ?? "");
  if (/\[rejected\].*\((non-fast-forward|fetch first)\)/.test(text)) return "Pull first, then push again";
  if (/Please commit your changes or stash them/.test(text)) return "Commit or stash your changes, then try again";
  if (/patch does not apply/.test(text)) return "Line endings differ; stage the whole file instead";
  if (/no tracking information/.test(text)) return "Publish the branch first, then pull";
  return "See details";
}
