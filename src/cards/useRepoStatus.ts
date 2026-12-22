import { useEffect, useMemo, useRef, useState } from "react";
import { activity } from "../board/activity";
import { coalesce } from "./logic/coalesce";
import { errorText, repoStatus, watchWorktree } from "../api";
import type { RepoStatus } from "../types";

/** Status of a worktree, kept current by the folder watcher and window focus. */
export function useRepoStatus(worktree: string) {
  const [status, setStatus] = useState<RepoStatus>();
  const [error, setError] = useState("");
  const branch = useRef<string | undefined>(undefined);
  // one git run at a time; a change during a run queues exactly one more
  const refresh = useMemo(
    () =>
      coalesce(() =>
        repoStatus(worktree).then(
          (s) => ((branch.current = s.branch ?? undefined), setStatus(s), setError("")),
          (e) => setError(errorText(e)),
        ),
      ),
    [worktree],
  );

  useEffect(() => {
    refresh();
    const stop = watchWorktree(worktree, (refs) => {
      if (!refs) activity.changed(worktree, Date.now(), branch.current);
      refresh();
    });
    window.addEventListener("focus", refresh);
    return () => {
      stop();
      window.removeEventListener("focus", refresh);
    };
  }, [worktree, refresh]);

  return { status, error, refresh };
}
