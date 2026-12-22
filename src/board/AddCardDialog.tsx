/** Add a card: pick its kind, a repository, and for Changes a worktree. */
import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { errorText, scanFolder, worktreeSummaries } from "../api";
import type { CardKind, RepoInfo } from "../types";
import { Button, Dialog, Switch, Tooltip } from "../ui/kit";
import { Icon } from "../ui/Icon";
import { useBoard } from "./context";
import { KIND_ICON } from "./needs";

const KINDS: { kind: CardKind; label: string; hint: string }[] = [
  { kind: "changes", label: "Changes", hint: "Stage and commit one worktree" },
  { kind: "graph", label: "History", hint: "Commit graph" },
  { kind: "pr", label: "Pull requests", hint: "Open PRs on GitHub" },
  { kind: "worktrees", label: "Worktrees", hint: "Every worktree of a repo" },
  { kind: "terminal", label: "Terminal", hint: "A shell in any folder" },
];
const FOLDER_KEY = "espalier.folder";
const RECENT_KEY = "espalier.recentFolders";

/** Folders scanned before, newest first, at most six. */
function recentFolders(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((f) => typeof f === "string") : [];
  } catch {
    return [];
  }
}
const remember = (folder: string) =>
  localStorage.setItem(RECENT_KEY, JSON.stringify([folder, ...recentFolders().filter((f) => f !== folder)].slice(0, 6)));
const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? path;

/** With `group`, the repository starts as the group's and the new card joins the group (a switch turns that off);
 * `kind` picks the card type to start with. */
export function AddCardDialog({ group, kind: first, onClose }: { group?: string; kind?: CardKind; onClose: () => void }) {
  const { openCard, addGroup, groups, openRepoGroup } = useBoard();
  const target = groups.find((g) => g.id === group);
  // a whole repo workspace comes first, except when adding into a group
  const [kind, setKind] = useState<CardKind | "group" | "repo">(first ?? (target ? "changes" : "repo"));
  const [intoGroup, setIntoGroup] = useState(Boolean(target));
  const [folder, setFolder] = useState(target?.repoPath ?? localStorage.getItem(FOLDER_KEY) ?? "");
  const [repos, setRepos] = useState<RepoInfo[] | null>(null);
  const [repoId, setRepoId] = useState("");
  const [worktree, setWorktree] = useState("");
  const [changed, setChanged] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const recent = recentFolders();

  const repo = repos?.find((r) => r.id === repoId);

  const scan = async (path: string) => {
    setError("");
    try {
      const found = await scanFolder(path);
      localStorage.setItem(FOLDER_KEY, path);
      setRepos(found);
      setRepoId(found[0]?.id ?? "");
      setWorktree(found[0]?.worktrees[0]?.path ?? "");
      if (found.length === 0) setError("No git repository in that folder.");
      else remember(path);
    } catch (e) {
      setError(errorText(e));
    }
  };

  // scanning the remembered folder on open saves a click
  useEffect(() => {
    if (folder) void scan(folder);
  }, []);

  useEffect(() => {
    if (!repo) return;
    let stale = false;
    setChanged({});
    worktreeSummaries(repo.worktrees[0].path).then(
      (list) => !stale && setChanged(Object.fromEntries(list.map((s) => [s.worktree.path, s.changed]))),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [repo?.id]);

  const browse = async () => {
    const picked = await open({ directory: true });
    if (typeof picked === "string") {
      setFolder(picked);
      // a terminal takes any folder: no repository needed
      if (kind !== "terminal") await scan(picked);
    }
  };

  const pickFolder = (f: string) => {
    setFolder(f);
    void scan(f);
  };

  const add = () => {
    if (kind === "group") addGroup();
    else if (kind === "repo") {
      if (!repo) return;
      void openRepoGroup(repo.worktrees[0].path);
    } else if (kind === "terminal") {
      const path = folder.trim();
      if (!path) return;
      openCard({ kind, repoId: `folder:${path}`, repoName: baseName(path), repoPath: path, groupId: intoGroup && target ? target.id : undefined });
    } else if (repo) {
      openCard({
        kind, repoId: repo.id, repoName: repo.name, repoPath: repo.worktrees[0].path,
        worktree: kind === "changes" ? worktree : undefined,
        groupId: intoGroup && target ? target.id : undefined,
      });
    } else return;
    onClose();
  };

  return (
    <Dialog
      title="Add a card"
      open
      onClose={onClose}
      footer={
        <>
          {target && kind !== "group" && kind !== "repo" && (
            <label className="switch-label">
              <Switch label={`Add to group “${target.name}”`} checked={intoGroup} onChange={setIntoGroup} />
              Add to group “{target.name}”
            </label>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={add} disabled={kind === "terminal" ? !folder.trim() : kind !== "group" && !repo}>{kind === "group" ? "Add group" : kind === "repo" ? "Open repo" : "Add card"}</Button>
        </>
      }
    >
        <div className="kinds" role="radiogroup" aria-label="Card type">
          {!target && (
            <button type="button" role="radio" aria-checked={kind === "repo"} className={`kindtile${kind === "repo" ? " on" : ""}`} onClick={() => setKind("repo")}>
              <Icon name="ci-repo" />
              <b>Repo workspace</b>
              <small>Worktrees, changes, pull requests and a terminal</small>
            </button>
          )}
          {KINDS.map((k) => (
            <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} className={`kindtile${kind === k.kind ? " on" : ""}`} onClick={() => setKind(k.kind)}>
              <Icon name={KIND_ICON[k.kind]} />
              <b>{k.label}</b>
              <small>{k.hint}</small>
            </button>
          ))}
          {!target && (
            <button type="button" role="radio" aria-checked={kind === "group"} className={`kindtile${kind === "group" ? " on" : ""}`} onClick={() => setKind("group")}>
              <Icon name="ci-layers" />
              <b>Group</b>
              <small>Hold cards together</small>
            </button>
          )}
        </div>
        {kind !== "group" && <div className="field">
          <label htmlFor="add-folder">{kind === "terminal" ? "Folder" : "Repository"}</label>
          <div className="input">
            <Icon name="ci-repo" />
            <input
              id="add-folder"
              value={folder}
              placeholder={kind === "terminal" ? "Any folder" : "A repository, or a folder of repositories"}
              onChange={(e) => setFolder(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && kind !== "terminal" && scan(folder)}
            />
            <button type="button" className="btn ghost" onClick={browse}>Browse…</button>
          </div>
          {recent.length > 0 && (
            <div className="recent">
              Recent:{" "}
              {recent.map((f, i) => (
                <span key={f}>
                  {i > 0 && " · "}
                  <Tooltip label={f}><button type="button" className="linkbtn" onClick={() => pickFolder(f)}>{baseName(f)}</button></Tooltip>
                </span>
              ))}
            </div>
          )}
        </div>}
        {kind !== "group" && kind !== "terminal" && repos && repos.length > 1 && (
          <div className="field">
            <label>Repository in this folder</label>
            <div className="pick" role="radiogroup" aria-label="Repository">
              {repos.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={r.id === repoId}
                  className={`opt${r.id === repoId ? " on" : ""}`}
                  onClick={() => (setRepoId(r.id), setWorktree(r.worktrees[0].path))}
                >
                  <span className="radio" />
                  <span><b>{r.name}</b> <small>{r.worktrees[0].path}</small></span>
                  <span />
                </button>
              ))}
            </div>
          </div>
        )}
        {kind === "changes" && repo && (
          <div className="field">
            <label>Worktree</label>
            <div className="pick" role="radiogroup" aria-label="Worktree">
              {repo.worktrees.map((w) => (
                <button
                  key={w.path}
                  type="button"
                  role="radio"
                  aria-checked={w.path === worktree}
                  disabled={w.missing}
                  className={`opt${w.path === worktree ? " on" : ""}`}
                  onClick={() => setWorktree(w.path)}
                >
                  <span className="radio" />
                  <span><b>{w.branch ?? "(detached)"}</b> <small>{w.missing ? "folder missing" : baseName(w.path)}{w.is_main ? " · Original checkout" : ""}</small></span>
                  {changed[w.path] ? <span className="pill changes num">{changed[w.path]} changed</span> : <span />}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && kind !== "terminal" && <p className="error">{error}</p>}
    </Dialog>
  );
}
