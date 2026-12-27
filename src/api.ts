/** Typed calls to the Rust commands. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  AppError, Branch, Commit, Compare, FileDiff, FileEntry, Pr, PrCommit, PrFiles, PrFilter, PrState, RepoInfo, RepoStatus, Side, Stash, WorktreeSummary,
} from "./types";

export const openRepo = (path: string) => invoke<RepoInfo>("open_repo", { path });
export const scanFolder = (path: string) => invoke<RepoInfo[]>("scan_folder", { path });
export const repoStatus = (worktree: string) => invoke<RepoStatus>("repo_status", { worktree });
export const fileDiff = (worktree: string, path: string, side: Side) =>
  invoke<FileDiff>("file_diff", { worktree, path, side });

/** A readable message for anything a command can throw. */
export function errorText(e: unknown): string {
  const err = e as AppError & { detail?: any };
  switch (err?.kind) {
    case "NotARepo": return "This folder is not a git repository.";
    case "Stale": return "The files changed since you looked. Nothing was done; check again.";
    case "Missing": return `Not installed or not on PATH: ${err.detail}`;
    case "Timeout": return "The command took too long and was stopped.";
    case "Refused": return String(err.detail);
    case "Git": return String(err.detail.stderr || `git ${err.detail.args} failed`).trim();
    default: return String(e);
  }
}

/**
 * Watches a worktree and calls `onChange` after each change; `refs` is true when branches, tags or HEAD moved.
 * Returns a function that stops.
 */
export function watchWorktree(worktree: string, onChange: (refs: boolean) => void): () => void {
  const listening = listen<{ worktree: string; refs: boolean }>(
    "repo-changed",
    (e) => e.payload.worktree === worktree && onChange(e.payload.refs),
  );
  const watching = invoke("watch", { worktree }).then(() => true, () => false);
  return () => {
    listening.then((stop) => stop());
    watching.then((ok) => ok && invoke("unwatch", { worktree }));
  };
}

export const stage = (worktree: string, paths: string[]) => invoke<void>("stage", { worktree, paths });
export const unstage = (worktree: string, paths: string[]) => invoke<void>("unstage", { worktree, paths });
export const stageHunk = (worktree: string, path: string, hunkId: string) =>
  invoke<void>("stage_hunk", { worktree, path, hunkId });
export const unstageHunk = (worktree: string, path: string, hunkId: string) =>
  invoke<void>("unstage_hunk", { worktree, path, hunkId });
export const commit = (worktree: string, message: string, amend: boolean) =>
  invoke<string>("commit", { worktree, message, amend });
export const headIsPushed = (worktree: string) => invoke<boolean>("head_is_pushed", { worktree });
export const fetchRemotes = (worktree: string) => invoke<string>("fetch", { worktree });
export const pull = (worktree: string) => invoke<string>("pull", { worktree });
export const push = (worktree: string) => invoke<string>("push", { worktree });
/** Fetch that also forgets remote branches deleted on the server. */
export const fetchPrune = (worktree: string) => invoke<string>("fetch_prune", { worktree });
/** Pull that replays local commits on top; undone if it fails. */
export const pullRebase = (worktree: string) => invoke<string>("pull_rebase", { worktree });
/** Pull (rebase) then push. */
export const sync = (worktree: string) => invoke<string>("sync", { worktree });
/** Undo the last unpushed commit, keeping its changes staged. */
export const undoLastCommit = (worktree: string) => invoke<void>("undo_last_commit", { worktree });
/** Stash only staged changes. */
export const stashStaged = (worktree: string, message: string) => invoke<string>("stash_staged", { worktree, message });
/** Make a branch at the current commit; `switchTo` also checks it out. */
export const createBranch = (worktree: string, name: string, switchTo: boolean) =>
  invoke<void>("create_branch", { worktree, name, switchTo });
/** Add one file to the worktree's .gitignore. */
export const addToGitignore = (worktree: string, path: string) => invoke<void>("add_to_gitignore", { worktree, path });
export const discard = (worktree: string, files: { path: string; fingerprint: string | null }[]) =>
  invoke<string>("discard", { worktree, files });
export const discardHunk = (worktree: string, path: string, hunkId: string) =>
  invoke<string>("discard_hunk", { worktree, path, hunkId });
export const undoDiscard = (id: string) => invoke<void>("undo_discard", { id });
export const stashList = (worktree: string) => invoke<Stash[]>("stash_list", { worktree });
export const stashPush = (worktree: string, message: string, includeUntracked: boolean) =>
  invoke<string>("stash_push", { worktree, message, includeUntracked });
export const stashApply = (worktree: string, oid: string) => invoke<string>("stash_apply", { worktree, oid });
export const stashPop = (worktree: string, index: number, oid: string) =>
  invoke<string>("stash_pop", { worktree, index, oid });
export const stashDrop = (worktree: string, index: number, oid: string) =>
  invoke<string>("stash_drop", { worktree, index, oid });

export const branches = (repo: string) => invoke<Branch[]>("branches", { repo });
export const createWorktree = (repo: string, path: string, branch: string, createFrom: string | null) =>
  invoke<void>("create_worktree", { repo, path, branch, createFrom });
export const removeWorktree = (repo: string, path: string) => invoke<void>("remove_worktree", { repo, path });
export const switchBranch = (worktree: string, branch: string) => invoke<void>("switch_branch", { worktree, branch });
export const worktreeSummaries = (repo: string) => invoke<WorktreeSummary[]>("worktree_summaries", { repo });
export const commits = (repo: string, branch: string | null, skip: number, limit: number) =>
  invoke<Commit[]>("commits", { repo, branch, skip, limit });

/** Files one commit changed against its first parent, with line counts. */
export const commitFiles = (repo: string, oid: string) => invoke<FileEntry[]>("commit_files", { repo, oid });

/** Both versions of one file in a commit; `origPath` is the old name of a renamed file. */
export const commitFileDiff = (repo: string, oid: string, path: string, origPath: string | null) =>
  invoke<FileDiff>("commit_file_diff", { repo, oid, path, origPath });

/** Commits only `head` has (ahead), only `base` has (behind), and the files `head` changed. */
export const compare = (repo: string, base: string, head: string) => invoke<Compare>("compare", { repo, base, head });

export const listPrs = (repo: string, filter: PrFilter, branch: string | null, state: PrState = "Open") =>
  invoke<Pr[]>("list_prs", { repo, filter, branch, state });
/** Commits of one pull request, oldest first. */
export const prCommits = (repo: string, number: number) => invoke<PrCommit[]>("pr_commits", { repo, number });
/** Deletes the refs Espalier fetched for one pull request. */
export const dropPrRefs = (repo: string, number: number) => invoke<void>("drop_pr_refs", { repo, number });
export const prFiles = (repo: string, number: number, base: string) => invoke<PrFiles>("pr_files", { repo, number, base });
export const prFileDiff = (repo: string, base: string, head: string, path: string) =>
  invoke<FileDiff>("pr_file_diff", { repo, base, head, path });

export const loadBoards = () => invoke<unknown>("load_boards");
export const saveBoards = (boards: unknown) => invoke<void>("save_boards", { boards });
export const detectEditors = () => invoke<string[]>("detect_editors");
export const takeOpenRequest = () => invoke<string | null>("take_open_request");
export const resolveFolder = (path: string) => invoke<{ repo: RepoInfo; worktree: string }>("resolve_folder", { path });

const EDITOR_KEY = "espalier.editor";
/** The editor command template the user picked, e.g. `code -g {file}`. */
export const editorTemplate = () => localStorage.getItem(EDITOR_KEY) ?? "";
export const setEditorTemplate = (t: string) => localStorage.setItem(EDITOR_KEY, t);

/** Opens a file of a worktree (or the folder when `path` is empty) in the chosen editor. */
export const openInEditor = (worktree: string, path: string) =>
  invoke<void>("open_in_editor", { worktree, path, template: editorTemplate() });

import type { CheckRun, Prefs, WtView } from "./types";

/** Every repo-group worktree with its state, from the Rust tracker. */
export const trackerViews = () => invoke<WtView[]>("tracker_views");
/** The user interacted with a worktree, so it is no longer new or done. */
export const trackerSeen = (worktree: string) => invoke<void>("tracker_seen", { worktree });
/** Calls `cb` whenever the tracker's views change. Returns a function that stops. */
export function onTracker(cb: (views: WtView[]) => void): () => void {
  const listening = listen<WtView[]>("tracker", (e) => cb(e.payload));
  return () => void listening.then((stop) => stop());
}
export const getPrefs = () => invoke<Prefs>("get_prefs");
/** Changes some settings and returns them all; keys with a bad value are left as they were. */
export const setPrefs = (patch: Partial<Prefs>) => invoke<Prefs>("set_prefs", { patch });
/** Check runs of one pull request; none when it has no checks. */
export const prChecks = (repo: string, number: number) => invoke<CheckRun[]>("pr_checks", { repo, number });
/** Events (`focus-worktree`, `open-palette`, `open-folder`) sent while the window was being rebuilt
 * from the tray. Call once the page listens, and handle each as if it had just arrived. */
export const takePendingEvents = () => invoke<[string, unknown][]>("take_pending_events");
/** Finishes a close once the boards are saved: hides the window to the tray, or quits when that setting is off. */
export const hideWindow = () => invoke<void>("hide_window");
/** Why the saved hotkey could not be taken at start, or null when it works. */
export const hotkeyError = () => invoke<string | null>("hotkey_error");
