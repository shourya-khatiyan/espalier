/** Draft commit messages, one per worktree, kept as one JSON object so they survive closing the app. */

/** The draft for `worktree` in the stored text `raw`; empty when there is none or the text cannot be read. */
export function draftOf(raw: string | null, worktree: string): string {
  try {
    const text = JSON.parse(raw ?? "{}")?.[worktree];
    return typeof text === "string" ? text : "";
  } catch {
    return "";
  }
}

/** `all` with `worktree`'s draft set to `text`, or removed when `text` is empty (after a commit). */
export function withDraft(all: Record<string, string>, worktree: string, text: string): Record<string, string> {
  const { [worktree]: _, ...rest } = all;
  return text ? { ...rest, [worktree]: text } : rest;
}
