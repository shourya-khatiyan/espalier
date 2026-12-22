import { useCallback, useState } from "react";
import { errorText } from "../api";
import type { AppError } from "../types";
import { toast } from "../ui/kit/toast";
import { nextStep, summarize, type SummaryAction } from "./summarize";

/** Which summary each git action's label gets; other actions only speak up when they fail. */
const SUMMARY: Record<string, SummaryAction> = {
  Pushing: "push", Publishing: "push", Pulling: "pull", Fetching: "fetch", Syncing: "sync", Committing: "commit", Amending: "commit",
  Stashing: "stash", Discarding: "discard", Switching: "switch", Creating: "worktree", Deleting: "worktree",
};

/** Runs one git action at a time and reports how it went in a toast: a plain summary with git's output under
 * Details, or the failure with a next step. `branch` names the branch in summaries; a run can name another
 * (the branch it switches to). */
export function useAction(after: () => void, branch?: string) {
  const [busy, setBusy] = useState("");

  const run = useCallback(
    async (label: string, action: () => Promise<unknown>, target = branch) => {
      setBusy(label);
      try {
        const out = await action();
        const text = typeof out === "string" ? out.trim() : "";
        if (SUMMARY[label]) toast.ok(summarize(SUMMARY[label], text, target), text || undefined);
        else if (label === "Copying") toast.ok("Copied to the clipboard");
        return true;
      } catch (e) {
        // git failures get a next step and their raw text under Details; the app's own refusals are already plain
        const git = (e as AppError)?.kind === "Git";
        toast.fail(`${label} failed`, git ? nextStep(e as AppError) : errorText(e), git ? errorText(e) : undefined);
        return false;
      } finally {
        setBusy("");
        after();
      }
    },
    [after, branch],
  );

  return { busy, run };
}
