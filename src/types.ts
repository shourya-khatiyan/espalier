/** Shapes shared with the Rust backend. */

export type AppError = { kind: string; detail?: unknown };

export type Worktree = {
  path: string;
  branch: string | null;
  head: string;
  is_main: boolean;
  locked: boolean;
  missing: boolean;
};

export type RepoInfo = { id: string; name: string; worktrees: Worktree[] };

export type FileEntry = {
  path: string;
  orig_path: string | null;
  code: string;
  fingerprint: string | null;
  /** Lines added and removed; null for binary, too large or conflicted files. */
  added: number | null;
  deleted: number | null;
};

export type RepoStatus = {
  branch: string | null;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  conflicts: FileEntry[];
  staged: FileEntry[];
  changes: FileEntry[];
};

export type Side = "staged" | "unstaged";

export type Hunk = { id: string; old_start: number; old_lines: number; new_start: number; new_lines: number };

export type FileDiff = {
  old: string;
  new: string;
  hunks: Hunk[];
  notice: "Binary" | "TooLarge" | "Link" | null;
};

export type CardKind = "changes" | "diff" | "graph" | "pr" | "worktrees" | "terminal";

export type DiffTarget =
  | { worktree: string; path: string; side: Side }
  /** A PR file; with `conflict`, `head` is the trial merge and the diff shows the conflict markers. */
  | { repoPath: string; pr: number; path: string; base: string; head: string; conflict?: boolean }
  | { repoPath: string; oid: string; path: string; origPath: string | null };

export type Card = {
  id: string;
  kind: CardKind;
  repoId: string;
  repoName: string;
  repoPath: string;
  worktree?: string;
  branch?: string;
  /** For a changes card: fingerprints of files as they were when last looked at. */
  seen?: Record<string, string>;
  /** For a changes card: list or folder tree, sort order and +/− counts. */
  view?: "list" | "tree";
  /** For a changes card: the terminal panel is shown. */
  terminal?: boolean;
  sort?: "name" | "path" | "status";
  counts?: boolean;
  /** For a diff card: the card that opened it. */
  source?: string;
  target?: DiffTarget;
  /** The group the card sits in, and its place there; its x and y are then ignored. */
  groupId?: string;
  order?: number;
  /** For a changes card in a repo group: it is the group's Changes spot, showing the picked worktree (`worktree`)
   * or, with none picked, the one that most needs the user. */
  spot?: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type Stash = { index: number; oid: string; message: string };

export type Branch = { name: string; checked_out_at: string | null };

export type WorktreeSummary = { worktree: Worktree; changed: number; ahead: number; behind: number; last_commit: string };

export type Commit = { oid: string; parents: string[]; author: string; time: number; refs: string[]; subject: string };

/** Two branches side by side: commits each lacks and the files the head side changed. */
export type Compare = { ahead: Commit[]; behind: Commit[]; files: FileEntry[] };

export type Checks = "Pass" | "Fail" | "Pending" | "None";

export type PrFilter = "All" | "Mine" | "ReviewRequested";

export type PrState = "Open" | "Closed";

export type Label = { name: string; color: string };

export type PrCommit = { oid: string; subject: string; author: string; date: string };

export type Pr = {
  number: number; title: string; author: string; head: string; base: string;
  draft: boolean; checks: Checks; review: string; url: string;
  labels: Label[]; created_at: string; state: "OPEN" | "CLOSED" | "MERGED"; additions: number; deletions: number; changed_files: number;
};

/** Files of a pull request. `base_tip` is the base branch now; `merge.tree` is a trial merge of the PR
 * into it (conflicting files keep their markers). `mergeable` and `merge_state` are GitHub's answer, or "". */
export type PrFiles = {
  base: string;
  head: string;
  files: FileEntry[];
  base_tip: string;
  merge: { tree: string; conflicts: string[] };
  mergeable: string;
  merge_state: string;
};

/** A frame that holds cards in order and lays them out itself. */
/** A group on the board. `free` means its cards keep their own places inside it; a group without it
 * (older boards, or one just made) gets its cards laid out in rows once. */
export type Group = {
  id: string; title: string; color: string | null; collapsed: boolean; x: number; y: number; free?: boolean;
  /** A repo group: bound to one repository, its cards sit in fixed slots. */
  repo?: { id: string; name: string; path: string };
  /** For a repo group: worktree paths the user has seen; any other worktree is "new". */
  seenWorktrees?: string[];
};

export type SavedBoard = { name: string; cards: Card[]; groups?: Group[] };
export type SavedBoards = { current: string; boards: SavedBoard[] };

/** What a repo-group worktree shows: an agent is working, it looks done, it has changes, it is new, or nothing. */
export type WtState = "working" | "done" | "changes" | "new" | "quiet";

/** One repo-group worktree as the Rust tracker sees it. `boards` lists every [board name, group id] showing it. */
export type WtView = {
  path: string; repo_path: string; repo_name: string; branch: string | null;
  state: WtState; changed: number; boards: [string, string][];
};

/** Settings saved on the Rust side. `idle_minutes` 0 turns "looks done" off; `paused_until` is in ms since 1970. */
export type Prefs = {
  idle_minutes: number; close_to_tray: boolean; start_at_login: boolean; hotkey: string;
  paused_until: number | null; tips_seen: string[];
};

/** One check run of a pull request. `bucket` is "pass", "fail", "pending", "skipping" or "cancel". */
export type CheckRun = { name: string; state: string; bucket: string; link: string | null };
