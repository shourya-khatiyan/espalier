/** What the big button under the commit message does, like VS Code's Source Control view. */
import type { RepoStatus } from "../../types";

export type PrimaryAction = { kind: "commit" } | { kind: "sync"; ahead: number; behind: number } | { kind: "publish" };

/** Commit while there is anything to commit or a message is typed. Otherwise Sync when the branch
 * is ahead of or behind its upstream, or Publish when it has commits but no upstream yet. */
export function primaryAction(status: RepoStatus | null, message: string): PrimaryAction {
  const commit = { kind: "commit" } as const;
  if (!status || !status.branch || !status.head || message.trim()) return commit;
  if (status.conflicts.length || status.staged.length || status.changes.length) return commit;
  if (!status.upstream) return { kind: "publish" };
  if (status.ahead || status.behind) return { kind: "sync", ahead: status.ahead, behind: status.behind };
  return commit;
}

/** Whether Commit can run: it needs a message and at least one staged or changed file; `hint` says what is missing. */
export function commitAllowed(message: string, staged: number, changes: number): { ok: boolean; hint?: "Write a message first" | "Nothing to commit" } {
  if (!message.trim()) return { ok: false, hint: "Write a message first" };
  if (staged + changes === 0) return { ok: false, hint: "Nothing to commit" };
  return { ok: true };
}
