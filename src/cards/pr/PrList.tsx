/** The pull request list in GitHub's style: Open / Closed tabs, Author and Review filters, one row per PR. */
import { useEffect, useState } from "react";
import { prChecks } from "../../api";
import type { CheckRun, Pr, PrFilter, PrState } from "../../types";
import { Icon } from "../../ui/Icon";
import { MenuButton, Tooltip } from "../../ui/kit";
import { ago } from "../../ui/ago";
import { labelStyle } from "../logic/labelColor";
import { checksChip } from "./checks";
import { Skeleton } from "./Skeleton";

/** Icon and colour class for a PR's state, as GitHub draws it. */
export function stateIcon(pr: Pr): [string, string, string] {
  if (pr.state === "MERGED") return ["oi-git-merge", "pr-merged", "Merged"];
  if (pr.state === "CLOSED") return ["oi-git-pull-request", "pr-closed", "Closed"];
  return pr.draft ? ["oi-git-pull-request-draft", "pr-draft", "Draft"] : ["oi-git-pull-request", "pr-open", "Open"];
}

/** A review decision from gh, as a badge; nothing when there is no decision yet. */
function Review({ value }: { value: string }) {
  if (value === "APPROVED") return <span className="review ok">Approved</span>;
  if (value === "CHANGES_REQUESTED") return <span className="review req">Changes requested</span>;
  if (value === "REVIEW_REQUIRED") return <span className="review">Review required</span>;
  return null;
}

/** Check runs already read, by repository and PR number, so redrawing the list does not ask GitHub again. */
const readRuns = new Map<string, Record<number, CheckRun[]>>();

/** Rows drawn at first, and added by each "Show more". */
const PAGE = 20;

/** The list of `prs` of the repository at `repoPath`. Failing PRs get their check runs read once, to count the failures. */
export function PrList({ repoPath, prs, error, tab, setTab, filter, setFilter, theme, onOpen }: {
  repoPath: string; prs: Pr[] | undefined; error: string; tab: PrState; setTab: (t: PrState) => void;
  filter: PrFilter; setFilter: (f: PrFilter) => void; theme: "dark" | "light"; onOpen: (pr: Pr) => void;
}) {
  const now = Date.now() / 1000;
  const [runs, setRuns] = useState<Record<number, CheckRun[]>>(() => readRuns.get(repoPath) ?? {});
  const failing = (prs ?? []).filter((p) => p.checks === "Fail").map((p) => p.number).join(",");
  useEffect(() => {
    let stale = false;
    for (const n of failing.split(",").filter(Boolean).map(Number)) {
      if (readRuns.get(repoPath)?.[n]) continue;
      prChecks(repoPath, n).then((r) => {
        readRuns.set(repoPath, { ...readRuns.get(repoPath), [n]: r });
        if (!stale) setRuns((all) => ({ ...all, [n]: r }));
      }, () => {});
    }
    return () => {
      stale = true;
    };
  }, [repoPath, failing]);
  // back to one page when another list is shown
  const view = `${repoPath} ${tab} ${filter}`;
  const [more, setMore] = useState({ view, rows: PAGE });
  const rows = more.view === view ? more.rows : PAGE;
  const hidden = (prs?.length ?? 0) - rows;
  const count = prs && !error ? `${prs.length} ` : "";
  return (
    <>
      <div className="pr-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "Open"} className={tab === "Open" ? "on" : ""} onClick={() => setTab("Open")}>
          <Icon name="oi-git-pull-request" size={14} />
          {tab === "Open" ? count : ""}Open
        </button>
        <button type="button" role="tab" aria-selected={tab === "Closed"} className={tab === "Closed" ? "on" : ""} onClick={() => setTab("Closed")}>
          <Icon name="oi-check" size={14} />
          {tab === "Closed" ? count : ""}Closed
        </button>
        <span className="spacer" />
        {/* gh takes one of these at a time, so picking one clears the other */}
        <MenuButton
          className="select"
          label="Filter by author"
          tooltip={false}
          items={[
            { kind: "item", label: "Anyone", checked: filter !== "Mine", run: () => setFilter("All") },
            { kind: "item", label: "Me", checked: filter === "Mine", run: () => setFilter("Mine") },
          ]}
        >
          Author{filter === "Mine" ? ": me" : ""}
          <Icon name="ci-chevron-down" size={14} />
        </MenuButton>
        <MenuButton
          className="select"
          label="Filter by review"
          tooltip={false}
          items={[
            { kind: "item", label: "Any", checked: filter !== "ReviewRequested", run: () => setFilter("All") },
            { kind: "item", label: "Review requested from me", checked: filter === "ReviewRequested", run: () => setFilter("ReviewRequested") },
          ]}
        >
          Review{filter === "ReviewRequested" ? ": me" : ""}
          <Icon name="ci-chevron-down" size={14} />
        </MenuButton>
      </div>
      {error && <p className="error">{error}</p>}
      {!prs && !error && <Skeleton rows={4} text="Getting pull requests from GitHub…" />}
      {prs?.length === 0 && <p className="muted">No {tab.toLowerCase()} pull requests.</p>}
      {prs?.slice(0, rows).map((pr) => {
        const [icon, cls, state] = stateIcon(pr);
        const chip = checksChip(pr.checks, runs[pr.number]);
        const when = Date.parse(pr.created_at) / 1000;
        return (
          <button type="button" key={pr.number} className="pr" onClick={() => onOpen(pr)}>
            <Tooltip label={state}><span className={cls} aria-label={state}><Icon name={icon} /></span></Tooltip>
            <span className="t">
              {pr.title}
              {pr.labels.map((l) => <span key={l.name} className="label" style={labelStyle(l.color, theme)}>{l.name}</span>)}
            </span>
            <span className="side">
              {chip && <span className={`chk-chip ${chip.tone}`}><Icon name={chip.tone === "ok" ? "oi-check" : chip.tone === "bad" ? "oi-x" : "oi-dot-fill"} size={14} />{chip.text}</span>}
              <Review value={pr.review} />
            </span>
            <span className="sub">
              <span>#{pr.number} {pr.draft ? "drafted" : "opened"} {Number.isNaN(when) ? "" : ago(when, now, "long")} by {pr.author}</span>
              <span className="refs">
                <span className="mono-chip" title={pr.head}>{pr.head}</span>→<span className="mono-chip" title={pr.base}>{pr.base}</span>
              </span>
            </span>
          </button>
        );
      })}
      {hidden > 0 && (
        <button type="button" className="btn pr-more" onClick={() => setMore({ view, rows: rows + PAGE })}>
          Show {Math.min(PAGE, hidden)} more ({hidden} left)
        </button>
      )}
    </>
  );
}
