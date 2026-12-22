/** Earlier commit messages per repository, recalled with Up and Down in an empty message box. */

const MAX = 20;
const key = (repoId: string) => `espalier.history.${repoId}`;

/** Puts `message` first, without a duplicate, keeping at most 20. A blank message changes nothing. */
export function pushMessage(list: string[], message: string): string[] {
  const text = message.trim();
  if (!text) return list;
  return [text, ...list.filter((m) => m !== text)].slice(0, MAX);
}

/** The saved messages of one repository, newest first. */
export function loadHistory(repoId: string): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(key(repoId)) ?? "[]");
    return Array.isArray(list) ? list.filter((m) => typeof m === "string") : [];
  } catch {
    return [];
  }
}

/** Remembers a message that was just committed. */
export function rememberMessage(repoId: string, message: string) {
  localStorage.setItem(key(repoId), JSON.stringify(pushMessage(loadHistory(repoId), message)));
}
