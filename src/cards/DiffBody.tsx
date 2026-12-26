/** The diff itself. It carries CodeMirror, so `DiffView` loads it on first use. */
import { useEffect, useRef, useState } from "react";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { MergeView, unifiedMergeView } from "@codemirror/merge";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { oneDark } from "@codemirror/theme-one-dark";
import type { DiffTarget, FileDiff } from "../types";
import { commitFileDiff, discardHunk, errorText, fileDiff, prFileDiff, stageHunk, undoDiscard, unstageHunk, watchWorktree } from "../api";
import { useAction } from "./useAction";
import { coalesce } from "./logic/coalesce";
import { blockLabel } from "./logic/blockLabel";
import { Icon } from "../ui/Icon";

const NOTICES = {
  Binary: "Binary file, not shown.",
  TooLarge: "File is larger than 1 MB, not shown.",
  Link: "Symbolic link, not followed.",
};
/** Old and new version of the file in `target`, with Stage / Discard / Unstage buttons per block for worktree files.
 * Worktree diffs reload when the files change. */
export default function DiffBody({ target, inline, theme }: { target: DiffTarget; inline: boolean; theme: "dark" | "light" }) {
  const [diff, setDiff] = useState<FileDiff>();
  const [error, setError] = useState("");
  const [language, setLanguage] = useState<Extension>([]);
  // discarded blocks that can still be undone, newest last
  const [undos, setUndos] = useState<string[]>([]);
  const undo = undos[undos.length - 1];
  const host = useRef<HTMLDivElement>(null);
  const reload = useRef<() => void>(() => {});
  const { busy, run } = useAction(() => reload.current());
  const path = target.path;

  useEffect(() => {
    if ("worktree" in target) return;
    let stale = false;
    setDiff(undefined);
    const asked = "pr" in target
      ? prFileDiff(target.repoPath, target.base, target.head, target.path)
      : commitFileDiff(target.repoPath, target.oid, target.path, target.origPath);
    asked.then(
      (d) => !stale && (setDiff(d), setError("")),
      (e) => !stale && setError(errorText(e)),
    );
    return () => {
      stale = true;
    };
  }, [target]);

  useEffect(() => {
    if (!("worktree" in target)) return;
    let stale = false;
    let last = "";
    // one request at a time, so an older answer can never replace a newer one
    const load = coalesce(() =>
      fileDiff(target.worktree, target.path, target.side).then(
        (d) => {
          // an unchanged file keeps the view, so the scroll position stays
          const text = JSON.stringify(d);
          if (stale || text === last) return;
          last = text;
          setDiff(d);
          setError("");
        },
        (e) => !stale && setError(errorText(e)),
      ),
    );
    setDiff(undefined);
    setUndos([]);
    reload.current = load;
    load();
    const onFocus = () => load();
    const stop = watchWorktree(target.worktree, onFocus);
    window.addEventListener("focus", onFocus);
    return () => {
      stale = true;
      stop();
      window.removeEventListener("focus", onFocus);
    };
  }, [target]);

  useEffect(() => {
    let stale = false;
    setLanguage([]);
    LanguageDescription.matchFilename(languages, path)?.load().then((l) => !stale && setLanguage(l));
    return () => {
      stale = true;
    };
  }, [path]);

  useEffect(() => {
    if (!host.current || !diff || diff.notice) return;
    const common = [lineNumbers(), EditorState.readOnly.of(true), EditorView.editable.of(false), theme === "dark" ? oneDark : [], language];
    const collapse = { margin: 3, minSize: 6 };
    const view = inline
      ? new EditorView({
          parent: host.current,
          doc: diff.new,
          extensions: [...common, unifiedMergeView({ original: diff.old, mergeControls: false, collapseUnchanged: collapse })],
        })
      : new MergeView({
          parent: host.current,
          a: { doc: diff.old, extensions: common },
          b: { doc: diff.new, extensions: common },
          collapseUnchanged: collapse,
        });
    return () => view.destroy();
  }, [diff, inline, language, theme]);

  const lines = diff ? [diff.old.split("\n"), diff.new.split("\n")] : [[], []];
  const locked = Boolean(busy);

  return (
    <div className="diff-view">
      {error && <p className="error">{error}</p>}
      {!diff && !error && <p className="muted">Loading…</p>}
      {diff?.notice && <p className="muted">{NOTICES[diff.notice]}</p>}
      {undo && "worktree" in target && (
        <div className="hunk">
          {undos.length > 1 ? `${undos.length} blocks discarded.` : "Block discarded."}
          <button type="button" className="btn" disabled={locked} onClick={() => run("Restoring", () => undoDiscard(undo)).then((ok) => ok && setUndos((list) => list.slice(0, -1)))}>
            Undo
          </button>
        </div>
      )}
      {"worktree" in target && diff && diff.hunks.length > 0 && (
        <div className="hunks">
          {diff.hunks.map((h) => (
            <div key={h.id} className="hunk">
              <span className="num">{blockLabel(h, lines[0], lines[1])}</span>
              {target.side === "unstaged" ? (
                <>
                  <button type="button" className="btn" disabled={locked} onClick={() => run("Staging", () => stageHunk(target.worktree, target.path, h.id))}>
                    <Icon name="ci-add" size={14} />
                    Stage block
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={locked}
                    onClick={() => run("Discarding", async () => { const id = await discardHunk(target.worktree, target.path, h.id); setUndos((list) => [...list, id]); })}
                  >
                    <Icon name="ci-discard" size={14} />
                    Discard block
                  </button>
                </>
              ) : (
                <button type="button" className="btn" disabled={locked} onClick={() => run("Unstaging", () => unstageHunk(target.worktree, target.path, h.id))}>
                  <Icon name="ci-remove" size={14} />
                  Unstage block
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div ref={host} className="diff-host" />
    </div>
  );
}
