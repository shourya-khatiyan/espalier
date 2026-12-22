/** The menus of the Changes card: the everyday sync actions on top, the rest grouped in submenus. */
import {
  Archive, ArrowDown, ArrowDownUp, ArrowUp, Check, CheckCheck, Copy, Download, EyeOff, FileDiff, FileText, FolderOpen,
  GitBranch, GitBranchPlus, History, List, ListTree, Minus, Pencil, Plus, Undo2,
} from "lucide-react";
import { fromSections, type MenuItem } from "../../ui/kit/menuModel";
import type { Sort } from "../../ui/fileTree";

/** What the ⋯ menu can do. Each function runs one action; `locked` greys out git actions while one runs. */
export type MoreActions = {
  locked: boolean; hasChanges: boolean; hasStaged: boolean; hasStashes: boolean; view: "list" | "tree"; sort: Sort; fresh: number;
  sync(): void; pull(): void; pullRebase(): void; push(): void; fetch(): void; fetchPrune(): void;
  stageAll(): void; unstageAll(): void; discardAll(): void; undoCommit(): void;
  stash(): void; stashUntracked(): void; stashStaged(): void; applyLatest(): void; popLatest(): void;
  createBranch(): void; switchBranch(): void;
  setView(v: "list" | "tree"): void; setSort(s: Sort): void;
  reveal(): void; openFolder(): void; markSeen(): void;
};

/** Why git actions are off while another one runs. */
export const BUSY = "Wait for the current action to finish";

/** The first reason that applies, or undefined when the item can run. */
const why = (...checks: [boolean, string][]) => checks.find(([on]) => on)?.[1];

type Action = Extract<MenuItem, { kind: "item" }>;

/** An action row. */
const act = (label: string, icon: Action["icon"], run: () => void, more: Partial<Action> = {}): MenuItem => ({ kind: "item", label, icon, run, ...more });

/** The ⋯ menu: Pull, Push, Fetch, Sync and Switch branch on top; Commit, Changes, Stash, Branch, View and Open as submenus. */
export function changesMenu(a: MoreActions): MenuItem[] {
  const busy: [boolean, string] = [a.locked, BUSY];
  const noChanges: [boolean, string] = [!a.hasChanges, "No changes"];
  const noStaged: [boolean, string] = [!a.hasStaged, "Nothing staged"];
  const noStashes: [boolean, string] = [!a.hasStashes, "No stashes"];
  const nothingToStash: [boolean, string] = [!(a.hasChanges || a.hasStaged), "Nothing to stash"];
  return fromSections(
    [
      {
        title: "Sync",
        items: [
          act("Pull", ArrowDown, a.pull, { disabled: why(busy) }),
          act("Push", ArrowUp, a.push, { disabled: why(busy) }),
          act("Fetch", Download, a.fetch, { disabled: why(busy) }),
          act("Sync", ArrowDownUp, a.sync, { disabled: why(busy) }),
          act("Switch branch…", GitBranch, a.switchBranch, { disabled: why(busy) }),
        ],
      },
      { title: "Commit", items: [act("Undo last commit", History, a.undoCommit, { disabled: why(busy) })] },
      {
        title: "Changes",
        items: [
          act("Stage all changes", Plus, a.stageAll, { disabled: why(busy, noChanges) }),
          act("Unstage all changes", Minus, a.unstageAll, { disabled: why(busy, noStaged) }),
          { kind: "sep" },
          act("Discard all changes", Undo2, a.discardAll, { danger: true, disabled: why(busy, noChanges) }),
        ],
      },
      {
        title: "Stash",
        items: [
          act("Stash", Archive, a.stash, { disabled: why(busy, nothingToStash), tip: "Put your changes aside and clean the folder; apply them later" }),
          act("Stash, including new files", Archive, a.stashUntracked, { disabled: why(busy, nothingToStash) }),
          act("Stash staged", Archive, a.stashStaged, { disabled: why(busy, noStaged) }),
          { kind: "sep" },
          act("Apply latest stash", Check, a.applyLatest, { disabled: why(busy, noStashes) }),
          act("Pop latest stash", ArrowUp, a.popLatest, { disabled: why(busy, noStashes) }),
        ],
      },
      {
        title: "Branch",
        items: [
          act("Create branch…", GitBranchPlus, a.createBranch, { disabled: why(busy) }),
          { kind: "sep" },
          act("Pull (rebase)", ArrowDown, a.pullRebase, { disabled: why(busy) }),
          act("Fetch (prune)", Download, a.fetchPrune, { disabled: why(busy), tip: "Also forget remote branches that were deleted" }),
        ],
      },
      {
        title: "View",
        items: [
          act("View as list", List, () => a.setView("list"), { checked: a.view === "list" }),
          act("View as tree", ListTree, () => a.setView("tree"), { checked: a.view === "tree" }),
          { kind: "sep" },
          act("Sort by name", undefined, () => a.setSort("name"), { checked: a.sort === "name" }),
          act("Sort by path", undefined, () => a.setSort("path"), { checked: a.sort === "path" }),
          act("Sort by status", undefined, () => a.setSort("status"), { checked: a.sort === "status" }),
          { kind: "sep" },
          act(`Mark all seen${a.fresh ? ` (${a.fresh})` : ""}`, CheckCheck, a.markSeen, { disabled: why([a.fresh === 0, "Nothing new to mark"]) }),
        ],
      },
      {
        title: "Open",
        items: [act("Reveal in Explorer", FolderOpen, a.reveal), act("Open folder in editor", Pencil, a.openFolder)],
      },
    ],
    ["Sync"],
  );
}

/** Commit modes of the dropdown beside the Commit button. */
export type CommitMode = "commit" | "push" | "sync" | "amend" | "amend-staged";

/** The commit dropdown. "Commit staged (amend)" needs something staged. */
export function commitMenu(run: (m: CommitMode) => void, locked: boolean, hasStaged: boolean, hasHead: boolean): MenuItem[] {
  const busy: [boolean, string] = [locked, BUSY];
  const noHead: [boolean, string] = [!hasHead, "No commit to amend yet"];
  return [
    act("Commit", Check, () => run("commit"), { shortcut: "Ctrl+Enter", disabled: why(busy) }),
    act("Commit & push", ArrowUp, () => run("push"), { disabled: why(busy) }),
    act("Commit & sync", ArrowDownUp, () => run("sync"), { disabled: why(busy) }),
    { kind: "sep" },
    act("Commit (amend)", Pencil, () => run("amend"), { disabled: why(busy, noHead), tip: "Replace the last commit with this one" }),
    act("Commit staged (amend)", Pencil, () => run("amend-staged"), { disabled: why(busy, noHead, [!hasStaged, "Nothing staged"]) }),
  ];
}

/** What the right-click menu of a file row can do, on the selected files of one section. */
export type RowActions = {
  section: "conflicts" | "staged" | "changes"; count: number; locked: boolean;
  openChanges(): void; openFile(): void; stage(): void; unstage(): void; discard(): void;
  copyPath(): void; copyRelative(): void; reveal(): void; ignore(): void; selectAll(): void;
};

/** The right-click menu of file rows. */
export function rowMenu(a: RowActions): MenuItem[] {
  const many = a.count > 1 ? ` (${a.count})` : "";
  const one: [boolean, string] = [a.count !== 1, "Pick one file"];
  const busy: [boolean, string] = [a.locked, BUSY];
  return [
    act("Open changes", FileDiff, a.openChanges, { disabled: why(one) }),
    act("Open file", FileText, a.openFile, { shortcut: "Enter", disabled: why(one) }),
    { kind: "sep" },
    a.section === "staged"
      ? act(`Unstage${many}`, Minus, a.unstage, { shortcut: "Space", disabled: why(busy) })
      : act(`Stage${many}`, Plus, a.stage, { shortcut: "Space", disabled: why(busy) }),
    ...(a.section === "changes" ? [act(`Discard changes${many}`, Undo2, a.discard, { shortcut: "Del", danger: true, disabled: why(busy) })] : []),
    { kind: "sep" },
    act("Copy path", Copy, a.copyPath, { disabled: why(one) }),
    act("Copy relative path", Copy, a.copyRelative, { disabled: why(one) }),
    act("Reveal in Explorer", FolderOpen, a.reveal, { disabled: why(one) }),
    act("Add to .gitignore", EyeOff, a.ignore, { disabled: why(one, [a.section !== "changes", "Only for unstaged files"]) }),
    { kind: "sep" },
    act("Select all", CheckCheck, a.selectAll, { shortcut: "Ctrl+A" }),
  ];
}
