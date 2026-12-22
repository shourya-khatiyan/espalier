/** One pull request inside the card: title, state, whether it merges, its checks, and Commits and Files changed
 * tabs. Files and conflicts open in the diff panel. */
import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import * as api from "../../api";
import type { CheckRun, Pr, PrCommit, PrFiles } from "../../types";
import { useFloats } from "../../floats/context";
import { FileList } from "../../ui/FileList";
import { visiblePaths } from "../../ui/fileTree";
import { fileIcon } from "../../ui/fileIcon";
import { Icon } from "../../ui/Icon";
import { ago } from "../../ui/ago";
import { mergeSummary } from "./mergeBox";
import { checksChip, sortChecks } from "./checks";
import { Skeleton } from "./Skeleton";
import { stateIcon } from "./PrList";

export function PrPage({ cardId, repoPath, pr, onBack }: { cardId: string; repoPath: string; pr: Pr; onBack: () => void }) {
  const floats = useFloats();
  const [tab, setTab] = useState<"commits" | "files">("files");
  const [commits, setCommits] = useState<PrCommit[] | null>(null);
  const [files, setFiles] = useState<PrFiles | null>(null);
  const [error, setError] = useState("");
  const [runs, setRuns] = useState<CheckRun[] | "error" | null>(null);

  useEffect(() => {
    let stale = false;
    const fail = (e: unknown) => !stale && setError(api.errorText(e));
    api.prCommits(repoPath, pr.number).then((c) => !stale && setCommits(c), fail);
    api.prFiles(repoPath, pr.number, pr.base).then((f) => !stale && setFiles(f), fail);
    api.prChecks(repoPath, pr.number).then((r) => !stale && setRuns(r), () => !stale && setRuns("error"));
    return () => {
      stale = true;
    };
  }, [repoPath, pr.number, pr.base]);

  const [icon, , state] = stateIcon(pr);
  const merge = pr.state === "OPEN" && files ? mergeSummary(files, pr.base) : null;
  /** The file in the diff panel: the PR's change, or with `conflict` the trial merge with its markers. ↑ ↓ step
   * through the files as listed (or through the conflicts). */
  const openFile = (path: string, conflict = false) => {
    if (!files) return;
    const f = files.files.find((x) => x.path === path);
    floats.show({
      kind: "diff",
      target: conflict
        ? { repoPath, pr: pr.number, path, base: files.base_tip, head: files.merge.tree, conflict: true }
        : { repoPath, pr: pr.number, path, base: files.base, head: files.head },
      from: cardId,
      stat: conflict || !f ? undefined : { added: f.added, deleted: f.deleted },
      code: conflict ? undefined : f?.code,
      files: conflict ? files.merge.conflicts : visiblePaths(files.files, "tree", "path", new Set(), Infinity),
      go: (p) => openFile(p, conflict),
      worktreeLabel: `PR #${pr.number}`,
    });
  };
  const now = Date.now() / 1000;
  const n = commits?.length;
  return (
    <>
      <div className="prd-head">
        <button type="button" className="prd-back" onClick={onBack}>
          <Icon name="ci-arrow-left" />
          Pull requests
        </button>
        <div className="prd-title">{pr.title} <span>#{pr.number}</span></div>
        <div className="prd-meta">
          <span className={`state ${state.toLowerCase()}`}><Icon name={icon} size={14} />{state}</span>
          <span>
            <b>{pr.author}</b> {pr.state === "MERGED" ? "merged" : "wants to merge"}{n !== undefined && ` ${n} commit${n === 1 ? "" : "s"}`} into <span className="mono-chip">{pr.base}</span> from <span className="mono-chip">{pr.head}</span>
          </span>
          {pr.url.startsWith("https://github.com/") && (
            <button type="button" className="btn ghost" style={{ marginLeft: "auto" }} onClick={() => openUrl(pr.url)}>
              <Icon name="ci-link-external" size={14} />
              Open on GitHub
            </button>
          )}
        </div>
      </div>
      {merge && files && (
        <div className={`merge-box ${merge.tone}`} role="status">
          <div className="mb-head">
            <Icon name={merge.tone === "bad" ? "ci-warning" : merge.tone === "ok" ? "ci-check" : "ci-info"} />
            <div>
              <b>{merge.title}</b>
              <span>{merge.detail}</span>
            </div>
          </div>
          {files.merge.conflicts.length > 0 && (
            <ul className="mb-files" aria-label="Conflicting files">
              {files.merge.conflicts.map((path) => (
                <li key={path}>
                  <Icon name={fileIcon(path)} />
                  <span className="path" title={path}>{path}</span>
                  <button type="button" className="btn ghost" onClick={() => openFile(path, true)}>See conflict</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ChecksBox state={pr.checks} runs={runs} />
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "commits"} className={tab === "commits" ? "on" : ""} onClick={() => setTab("commits")}>
          <Icon name="oi-git-commit" size={14} />
          Commits {n !== undefined && <span className="count num">{n}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === "files"} className={tab === "files" ? "on" : ""} onClick={() => setTab("files")}>
          <Icon name="oi-file-diff" size={14} />
          Files changed <span className="count num">{pr.changed_files}</span>
        </button>
        <span className="total num">
          <span className="c-A">+{pr.additions.toLocaleString()}</span> <span className="c-D">−{pr.deletions.toLocaleString()}</span>
        </span>
      </div>
      {error && <p className="error">{error}</p>}
      {tab === "files" && !error && (
        files ? (
          <FileList files={files.files} view="tree" label="Files changed" onOpen={(f) => openFile(f.path)} />
        ) : <Skeleton rows={5} text="Getting the PR branch from GitHub…" />
      )}
      {tab === "commits" && !error && (
        commits ? commits.map((c) => {
          const when = Date.parse(c.date) / 1000;
          return (
            <div key={c.oid} className="cm">
              <Icon name="oi-git-commit" />
              <div className="s">{c.subject}</div>
              <span className="sha">{c.oid.slice(0, 7)}</span>
              <div className="by">{c.author} committed {Number.isNaN(when) ? "" : ago(when, now, "long")}</div>
            </div>
          );
        }) : <Skeleton rows={4} text="Getting the commits from GitHub…" />
      )}
    </>
  );
}

/** How many runs show before "Show all". */
const SHOWN_RUNS = 6;

/** The PR's check runs, failing first; a failing run links to its job on GitHub. Nothing when the PR has no checks. */
function ChecksBox({ state, runs }: { state: Pr["checks"]; runs: CheckRun[] | "error" | null }) {
  const [all, setAll] = useState(false);
  const list = Array.isArray(runs) ? sortChecks(runs) : [];
  const chip = checksChip(state, list);
  if (!chip && !list.length) return null;
  const shown = all ? list : list.slice(0, SHOWN_RUNS);
  return (
    <section className="checks-box" aria-label="Checks">
      <div className="cb-head">
        {chip && <span className={`chk-chip ${chip.tone}`}>{chip.text}</span>}
        {runs === null && <span className="muted-inline">Reading the checks…</span>}
        {runs === "error" && <span className="muted-inline">The checks could not be read.</span>}
      </div>
      {shown.map((r, i) => (
        // two runs can share a name (one job in two workflows)
        <div key={`${i}:${r.name}`} className={`cb-row ${r.bucket}`}>
          <Icon name={r.bucket === "pass" ? "oi-check" : r.bucket === "fail" || r.bucket === "cancel" ? "oi-x" : "oi-dot-fill"} size={14} />
          <span className="name" title={r.name}>{r.name}</span>
          <span className="st">{RUN_WORDS[r.bucket] ?? r.state.toLowerCase()}</span>
          {r.bucket === "fail" && r.link?.startsWith("https://github.com/") && (
            <button type="button" className="linkbtn" onClick={() => openUrl(r.link!)}>See the job</button>
          )}
        </div>
      ))}
      {list.length > SHOWN_RUNS && (
        <button type="button" className="linkbtn cb-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>
      )}
    </section>
  );
}

/** Plain words for each check bucket. */
const RUN_WORDS: Record<string, string> = { pass: "Passed", fail: "Failed", pending: "Running", skipping: "Skipped", cancel: "Cancelled" };
