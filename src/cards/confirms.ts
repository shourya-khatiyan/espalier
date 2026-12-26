/** The wording of the cards' confirm boxes, kept as plain data so it can be tested. */
import type { ConfirmOpts } from "../ui/kit/AlertDialog";
import type { FileEntry } from "../types";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Before discarding unstaged changes: lists every file; the copies kept make it undoable. */
export function discardConfirm(files: Pick<FileEntry, "path">[]): ConfirmOpts {
  return {
    title: `Discard changes in ${plural(files.length, "file")}?`,
    body: "A copy is kept, so you can undo this from the card.",
    files: files.map((f) => f.path),
    confirmLabel: "Discard",
    danger: true,
  };
}

/** Before dropping a stash, which cannot be brought back. */
export function dropStashConfirm(message: string): ConfirmOpts {
  return { title: "Drop this stash?", body: `"${message}" will be deleted. This cannot be undone.`, confirmLabel: "Drop stash", danger: true };
}

/** Before deleting a worktree's folder: the branch stays; `closing` names the cards and terminals that close with it. */
export function removeWorktreeConfirm(path: string, branch: string, closing: string[]): ConfirmOpts {
  return {
    title: "Delete this worktree's folder?",
    body: `${path}\n\nThe branch "${branch}" stays, with all its commits. This cannot be undone.${closing.length ? "\n\nThese will close:" : ""}`,
    files: closing.length ? closing : undefined,
    confirmLabel: "Delete folder",
    danger: true,
  };
}

/** Before committing with nothing staged: everything gets staged, including `untracked` new files. */
export function commitAllConfirm(changes: number, untracked: string[]): ConfirmOpts {
  return {
    title: `Stage all ${plural(changes, "change")} and commit?`,
    body: `Nothing is staged.${untracked.length ? ` This includes ${plural(untracked.length, "new file")}:` : ""}`,
    files: untracked.length ? untracked : undefined,
    confirmLabel: "Stage all and commit",
  };
}

/** Before amending a commit that is already pushed. */
export const amendPushedConfirm: ConfirmOpts = {
  title: "Amend a pushed commit?",
  body: "The last commit is already pushed. Amending it rewrites shared history.",
  confirmLabel: "Amend anyway",
  danger: true,
};

/** Before undoing the last commit; its changes stay staged. */
export const undoCommitConfirm: ConfirmOpts = {
  title: "Undo the last commit?",
  body: "Its changes stay staged, so nothing is lost.",
  confirmLabel: "Undo commit",
};
