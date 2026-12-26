import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import * as api from "../api";
import type { Branch, Card, Commit } from "../types";
import { useBoard } from "../board/context";
import { CardHeader } from "../board/CardHeader";
import { useCardTerminal } from "./terminal/useCardTerminal";
import { LANE_COLORS, layoutGraph, type Row } from "./logic/graphLayout";
import { useFloats } from "../floats/context";
import { GitCompare } from "lucide-react";
import { IconButton, Select, Tooltip } from "../ui/kit";
import { ago } from "../ui/ago";
import { Drawn } from "../board/Drawn";

const ROW = 24;
const LANE = 14;
const PAGE = 200;
const MAX_LANES_WIDTH = 96;
const ALL = "*all*";
const paint = (n: number) => `var(--ref-${n % LANE_COLORS})`;

/** Coloured commit history of a repository. Clicking a commit lists its files in a panel beside it. */
export function GraphCard({ card }: { card: Card }) {
  const [list, setList] = useState<Commit[]>([]);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [branchList, setBranchList] = useState<Branch[]>([]);
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(400);
  const body = useRef<HTMLDivElement>(null);
  const { updateCard } = useBoard();
  const floats = useFloats();
  const [picked, setPicked] = useState<string | null>(null);
  const branch = card.branch ?? null;

  // an answer is used only if no newer reload started since it was asked for
  const generation = useRef(0);
  const loaded = useRef(0);

  const load = (skip: number, limit: number) => {
    const asked = skip === 0 ? ++generation.current : generation.current;
    setDone(true);
    return api.commits(card.repoPath, branch, skip, limit).then(
      (c) => {
        if (asked !== generation.current) return;
        setList((old) => {
          const next = skip === 0 ? c : [...old, ...c];
          loaded.current = next.length;
          return next;
        });
        setDone(c.length < limit);
        setError("");
      },
      (e) => {
        if (asked !== generation.current) return;
        setError(api.errorText(e));
        setDone(false);
      },
    );
  };

  useEffect(() => {
    setList([]);
    loaded.current = 0;
    load(0, PAGE);
    api.branches(card.repoPath).then(setBranchList, () => setBranchList([]));
    // file edits do not change history; only branch, tag and HEAD moves reload, keeping what was paged in
    return api.watchWorktree(card.repoPath, (refs) => {
      if (!refs) return;
      load(0, Math.min(Math.max(PAGE, loaded.current), 1000));
      api.branches(card.repoPath).then(setBranchList, () => setBranchList([]));
    });
  }, [card.repoPath, branch]);

  const loadMore = () => load(list.length, PAGE);

  const rows = useMemo(() => layoutGraph(list), [list]);
  // lanes past MAX_LANES_WIDTH are clipped so the messages keep their room
  const width = Math.min(MAX_LANES_WIDTH, (Math.max(0, ...rows.map((r) => Math.max(r.lane, ...r.edges.map((e) => Math.max(e.from, e.to))))) + 1) * LANE + 8);

  useEffect(() => {
    if (!body.current) return;
    const observer = new ResizeObserver(([e]) => setHeight(e.contentRect.height));
    observer.observe(body.current);
    return () => observer.disconnect();
  }, []);

  const local = useMemo(() => new Set(branchList.map((b) => b.name)), [branchList]);
  const now = Date.now() / 1000;
  const first = Math.max(0, Math.floor(scroll / ROW) - 10);
  const last = Math.min(list.length, Math.ceil((scroll + height) / ROW) + 10);

  const terminal = useCardTerminal(card, card.repoPath, "Terminal in this repository");
  return (
    <>
      <CardHeader id={card.id} kind="graph" title="History" repo={{ name: card.repoName, path: card.repoPath }}>
        {terminal.button}
        <Select
          label="Branch filter"
          value={branch ?? ALL}
          onChange={(v) => updateCard(card.id, { branch: v === ALL ? undefined : v })}
          options={[{ value: ALL, label: "All branches" }, ...branchList.map((b) => ({ value: b.name, label: b.name }))]}
        />
        <IconButton label="Compare branches" icon={GitCompare} onClick={() => floats.show({ kind: "compare", repoPath: card.repoPath, head: branch ?? undefined })} />
      </CardHeader>
      <div
        ref={body}
        className="card-body nodrag nowheel graph"
        onScroll={(e) => {
          const el = e.currentTarget;
          setScroll(el.scrollTop);
          if (!done && el.firstElementChild && el.scrollTop + el.clientHeight > el.scrollHeight - ROW * 20) {
            loadMore();
          }
        }}
      >
        <Drawn>
        {error && <p className="error">{error}</p>}
        {!error && list.length === 0 && <p className="muted">No commits.</p>}
        <div style={{ height: list.length * ROW, position: "relative" }}>
          {list.slice(first, last).map((c, k) => {
            const i = first + k;
            return (
              <GraphRow
                key={c.oid}
                commit={c}
                row={rows[i]}
                top={i * ROW}
                width={width}
                local={local}
                now={now}
                picked={picked === c.oid}
                onPick={(e) => {
                  setPicked(c.oid);
                  floats.show({ kind: "commit", repoPath: card.repoPath, commit: c, anchor: e.currentTarget.getBoundingClientRect(), from: card.id });
                }}
              />
            );
          })}
        </div>
        </Drawn>
      </div>
      {terminal.panel}
    </>
  );
}

/** One ref chip: local branches tinted with the lane colour, remote ones outlined, tags plain; HEAD gets a ring. */
function RefChip({ name, local, color }: { name: string; local: Set<string>; color: string }) {
  const head = name.startsWith("HEAD -> ") || name === "HEAD";
  const label = name.replace(/^HEAD -> /, "");
  if (label.startsWith("tag: ")) {
    return <span className="ref tag">{label.slice(5)}</span>;
  }
  return local.has(label) || head ? (
    <span className={`ref local${head ? " head" : ""}`} style={{ color }}>{label}</span>
  ) : (
    <span className="ref remote" style={{ color }}>{label}</span>
  );
}

function GraphRow({ commit, row, top, width, local, now, picked, onPick }: {
  commit: Commit; row: Row; top: number; width: number; local: Set<string>; now: number; picked: boolean; onPick: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const x = (lane: number) => lane * LANE + LANE / 2 + 4;
  const mid = ROW / 2;
  const when = new Date(commit.time * 1000).toLocaleString();
  return (
    <Tooltip label={`${commit.oid.slice(0, 10)} · ${commit.author} · ${when}`}>
    <button
      type="button"
      className={`g-row${picked ? " sel" : ""}`}
      style={{ top, height: ROW }}
      onClick={onPick}
    >
      <svg width={width} height={ROW} className="graph-lines" aria-hidden>
        {/* lines arriving from the row above are drawn by that row and continue here */}
        {row.edges.map((e, k) => (
          <path
            key={k}
            d={`M${x(e.from)} ${mid} C ${x(e.from)} ${ROW}, ${x(e.to)} ${ROW}, ${x(e.to)} ${ROW + mid}`}
            stroke={paint(e.color)}
            strokeWidth={2}
            fill="none"
          />
        ))}
        <circle cx={x(row.lane)} cy={mid} r={4} fill="var(--card)" stroke={paint(row.color)} strokeWidth={2} />
      </svg>
      {commit.refs.map((r) => <RefChip key={r} name={r} local={local} color={paint(row.color)} />)}
      <span className="s">{commit.subject}</span>
      <span className="a">{commit.author}</span>
      <span className="d">{ago(commit.time, now, "short")}</span>
    </button>
    </Tooltip>
  );
}
