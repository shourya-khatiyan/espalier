/** Ctrl+Shift+F: find changed files by name across every worktree on the board; a click opens the diff. */
import { useEffect, useMemo, useState } from "react";
import * as api from "../api";
import type { FileEntry, Side } from "../types";
import { useFloats } from "../floats/context";
import { Dialog } from "../ui/kit";
import { Icon } from "../ui/Icon";
import { fileIcon } from "../ui/fileIcon";

type Found = { worktree: string; label: string; from: string; files: (FileEntry & { side: Side })[] };

type Place = { path: string; label: string; from: string };

/** Lists every worktree to search: the given ones, plus each worktree of the repositories in `repos`
 * (Worktrees cards). `from` is the card a pinned diff should sit beside. */
async function allWorktrees(worktrees: Place[], repos: { path: string; from: string }[]): Promise<Place[]> {
  const more = await Promise.all(repos.map((r) => api.worktreeSummaries(r.path).then((list) => list.map((s) => ({ s, from: r.from })), () => [])));
  const seen = new Set(worktrees.map((w) => w.path));
  const extra = more.flat().filter(({ s }) => !s.worktree.missing && !seen.has(s.worktree.path) && (seen.add(s.worktree.path), true));
  return [...worktrees, ...extra.map(({ s, from }) => ({ path: s.worktree.path, label: s.worktree.branch ?? s.worktree.path, from }))];
}

export function SearchChanges({ worktrees, repos, onClose }: { worktrees: Place[]; repos: { path: string; from: string }[]; onClose: () => void }) {
  const floats = useFloats();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  // one repo_status per worktree, all at once
  useEffect(() => {
    let stale = false;
    allWorktrees(worktrees, repos).then((places) => Promise.all(
      places.map((w) =>
        api.repoStatus(w.path).then(
          (s): Found => ({
            worktree: w.path, label: w.label, from: w.from,
            files: [
              ...s.conflicts.map((f) => ({ ...f, side: "unstaged" as const })),
              ...s.staged.map((f) => ({ ...f, side: "staged" as const })),
              ...s.changes.map((f) => ({ ...f, side: "unstaged" as const })),
            ],
          }),
          (e) => (setErrors((list) => [...list, `${w.label}: ${api.errorText(e)}`]), null),
        ),
      ),
    )).then((all) => !stale && setFound(all.filter((f): f is Found => f !== null)));
    return () => {
      stale = true;
    };
  }, [worktrees, repos]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () => (found ?? []).map((f) => ({ ...f, files: f.files.filter((x) => x.path.toLowerCase().includes(q)) })).filter((f) => f.files.length),
    [found, q],
  );
  const total = shown.reduce((n, f) => n + f.files.length, 0);

  return (
    <Dialog title="Search changes" open onClose={onClose} bare className="palette search-changes">
      <div className="q">
        <Icon name="ci-search" />
        <input autoFocus aria-label="Changed file name" placeholder="Changed file name in any worktree" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="muted small">{found ? `${total} file${total === 1 ? "" : "s"}` : "Reading…"}</span>
      </div>
      <div className="list">
        {errors.map((e) => <p key={e} className="error pad">{e}</p>)}
        {found && shown.length === 0 && <p className="muted pad">{q ? "No changed file matches." : "No changes in any worktree on the board."}</p>}
        {shown.map((f) => (
          <div key={f.worktree}>
            <div className="grp">{f.label}</div>
            {f.files.map((file) => {
              const name = file.path.split("/").pop()!;
              const dir = file.path.slice(0, -name.length - 1);
              return (
                <button
                  type="button"
                  key={`${file.side}:${file.path}`}
                  className="it"
                  onClick={() => {
                    onClose();
                    floats.show({ kind: "diff", target: { worktree: f.worktree, path: file.path, side: file.side }, from: f.from, stat: { added: file.added, deleted: file.deleted }, code: file.code, files: [file.path], worktreeLabel: f.label });
                  }}
                >
                  <Icon name={fileIcon(file.path)} />
                  <span className="ellipsis">{name}<small>{dir}</small></span>
                  <span className="muted small">{file.side === "staged" ? "staged" : file.code}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </Dialog>
  );
}
