/** The files one commit changed, in a panel beside its row in the History card. */
import { Copy, FileText, X } from "lucide-react";
import { IconButton } from "../ui/kit";
import { useEffect, useState } from "react";
import * as api from "../api";
import type { FileEntry } from "../types";
import { useAction } from "../cards/useAction";
import { FileList } from "../ui/FileList";
import { visiblePaths } from "../ui/fileTree";
import { Float } from "../ui/Float";
import { Icon } from "../ui/Icon";
import { ago } from "../ui/ago";
import { useFloats, type FloatRequest } from "./context";

const WIDTH = 440;
const HEIGHT = 420;

/** Puts the panel to the right of the row, or to its left when there is no room, kept on screen. */
function placeBeside(anchor: DOMRect) {
  const room = window.innerWidth - anchor.right - 8 >= WIDTH;
  const left = room ? anchor.right + 8 : Math.max(8, anchor.left - WIDTH - 8);
  const top = Math.min(Math.max(8, anchor.top - 40), window.innerHeight - HEIGHT - 8);
  return { left: Math.min(left, window.innerWidth - WIDTH - 8), top: Math.max(8, top), width: WIDTH, maxHeight: HEIGHT };
}

/** Lists the commit's files; clicking one opens its diff above this panel. */
export function CommitFloat({ req, onClose }: { req: Extract<FloatRequest, { kind: "commit" }>; onClose: () => void }) {
  const { repoPath, commit, anchor, from } = req;
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [error, setError] = useState("");
  const floats = useFloats();
  const { run } = useAction(() => {});

  useEffect(() => {
    let stale = false;
    api.commitFiles(repoPath, commit.oid).then(
      (f) => !stale && setFiles(f),
      (e) => !stale && setError(api.errorText(e)),
    );
    return () => {
      stale = true;
    };
  }, [repoPath, commit.oid]);

  /** Shows file `f` of the commit in the diff panel, with the commit's other files a step away. */
  const open = (f: FileEntry) =>
    floats.show({
      kind: "diff", target: { repoPath, oid: commit.oid, path: f.path, origPath: f.orig_path }, from, stat: { added: f.added, deleted: f.deleted }, code: f.code,
      files: files ? visiblePaths(files, "list", "path", new Set(), Infinity) : [f.path],
      go: (path) => {
        const next = files?.find((x) => x.path === path);
        if (next) open(next);
      },
      worktreeLabel: `commit ${commit.oid.slice(0, 7)}`,
    });

  return (
    <Float label={`Commit ${commit.subject}`} onClose={onClose} className="commit-float" style={placeBeside(anchor)} clearScrim>
      <div className="float-head">
        <Icon name="oi-git-commit" />
        <span className="title" title={commit.subject}>{commit.subject}</span>
        <span className="actions">
          <IconButton label="Close" shortcut="Esc" icon={X} onClick={onClose} />
        </span>
      </div>
      <div className="commit-meta">
        <span className="avatar" aria-hidden>{commit.author.slice(0, 1).toUpperCase()}</span>
        {commit.author} · {ago(commit.time, Date.now() / 1000, "long")}
        <span className="sha">{commit.oid.slice(0, 7)}</span>
        <IconButton label="Copy commit id" icon={Copy} onClick={() => run("Copying", () => navigator.clipboard.writeText(commit.oid))} />
      </div>
      <div className="float-body">
        {error && <p className="error">{error}</p>}
        {!files && !error && <p className="muted">Loading…</p>}
        {files && files.length === 0 && <p className="muted">This commit changes no files.</p>}
        {files && files.length > 0 && (
          <FileList
            files={files}
            label="Files in this commit"
            onOpen={open}
            renderButtons={(f) =>
              f.code === "D" ? null : (
                <IconButton label="Open file" icon={FileText} onClick={() => run("Opening", () => api.openInEditor(repoPath, f.path))} />
              )
            }
          />
        )}
      </div>
    </Float>
  );
}
