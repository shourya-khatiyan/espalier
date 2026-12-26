/** Every worktree of a repository as one compact row, with create, switch and open. */
import { useEffect, useMemo, useRef, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useNodesStore, useReactFlow } from "@xyflow/react";
import { isCardNode, isGroupNode, type BoardNode } from "../board/nodes";
import { spotWorktree } from "../board/repoGroup";
import { useTracker } from "../board/tracker";
import { markTip, usePrefs } from "../board/prefs";
import { nextTip } from "../board/tips";
import { TipCallout } from "../board/Help";
import { cardsIn } from "./logic/cardsIn";
import { closeTerminal, hasShell, shellKey } from "./terminal/termStore";
import * as api from "../api";
import type { Branch, Card, WorktreeSummary, WtState as State } from "../types";
import { useBoard } from "../board/context";
import { CardHeader } from "../board/CardHeader";
import { useCardTerminal } from "./terminal/useCardTerminal";
import { Icon } from "../ui/Icon";
import { Button, confirm, IconButton, MenuButton, toast, Tooltip, type MenuItem } from "../ui/kit";
import { removeWorktreeConfirm } from "./confirms";
import { BUSY } from "./changes/menus";
import { Copy, Download, Ellipsis, FolderOpen, GitBranch, Layers, RefreshCw, SquarePen, SquareTerminal, Trash2 } from "lucide-react";
import { useAction } from "./useAction";
import { coalesce } from "./logic/coalesce";
import { activity, useActivity } from "../board/activity";
import { useSettings } from "../board/settings";
import { cardNeeds, KIND_NAME, reportChanged, statePill, useReportNeeds } from "../board/needs";
import { useFetchError } from "../board/useBackground";
import { ago } from "../ui/ago";
import { Drawn } from "../board/Drawn";

/** The folder as people say it: the main folder's own name, others relative to the main folder's parent. */
function folderName(path: string, main: string | undefined): string {
  const clean = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const here = clean(path);
  const parent = main ? clean(main).replace(/\/[^/]*$/, "") : "";
  return parent && here.startsWith(parent + "/") ? here.slice(parent.length + 1) : here;
}

/** A folder's last part, used to name a terminal card opened there. */
const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;

/** A worktree row's tooltip: what its badges mean, then its last commit. */
function rowTip(s: WorktreeSummary, idle: boolean, idleMinutes: number, onBoard: boolean): string {
  const parts = [
    s.worktree.is_main && "Original checkout: the folder the repository was cloned into",
    idle && `No file changes for ${idleMinutes} minutes`,
    s.changed > 0 && `${s.changed} changed file${s.changed === 1 ? "" : "s"}`,
    onBoard && "Has a Changes card on this board",
    s.ahead > 0 && `${s.ahead} to push`,
    s.behind > 0 && `${s.behind} to pull`,
    s.last_commit ? `Last commit: ${s.last_commit}` : s.worktree.path,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** What each tracker state is called on a worktree row. */
const STATE_LABEL: Record<State, string> = { working: "working", done: "done?", changes: "changes", new: "new", quiet: "quiet" };

/** A repo-group worktree's state: a coloured dot (pulsing while an agent works) and its word. */
function WtState({ state }: { state: State }) {
  return <span className={`wt-state ${state}`}><i aria-hidden />{STATE_LABEL[state]}</span>;
}

/** Every worktree of a repository; a row click opens or shows its Changes card (in a repo group: fills its spot). */
export function WorktreeCard({ card }: { card: Card }) {
  const [list, setList] = useState<WorktreeSummary[]>();
  const [branchList, setBranchList] = useState<Branch[]>([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const { openCard, removeCard, pickWorktree, markSeen } = useBoard();
  const flow = useReactFlow<BoardNode>();
  // worktrees that have a Changes card on the board, as text so the card only re-renders when that set changes
  const onBoardKey = useNodesStore((st) => (st.nodes as BoardNode[]).filter(isCardNode).filter((n) => n.data.card.kind === "changes").map((n) => n.data.card.worktree).join("\n"));
  const onBoard = useMemo(() => new Set(onBoardKey.split("\n")), [onBoardKey]);
  // in a repo group, rows show the tracker's state and a click fills the group's Changes spot
  const picked = useNodesStore((st) => {
    const nodes = st.nodes as BoardNode[];
    const group = nodes.find((n) => n.id === card.groupId && isGroupNode(n));
    if (!group || !isGroupNode(group) || !group.data.group.repo) return null;
    const spot = nodes.find((n) => isCardNode(n) && n.parentId === group.id && n.data.card.spot);
    return spot && isCardNode(spot) ? spot.data.card.worktree ?? "" : "";
  });
  const inRepo = picked !== null;
  // the one-time "click a worktree" tip sits on the first repo group's Worktrees card
  const first = useNodesStore((st) => {
    const nodes = st.nodes as BoardNode[];
    const group = nodes.find((n) => isGroupNode(n) && n.data.group.repo);
    return nodes.find((n) => isCardNode(n) && n.parentId === group?.id && n.data.card.kind === "worktrees")?.id;
  });
  const tips = usePrefs()?.tips_seen;
  const showTip = first === card.id && tips !== undefined && nextTip(tips, { firstLaunch: true, hasRepoGroup: true }) === "click-worktree";
  const views = useTracker();
  const state = new Map(views.map((v) => [v.path, v]));
  const inSpot = inRepo ? spotWorktree(views, card.repoPath, picked || undefined) : null;

  // every worktree's watcher calls this; bursts fold into one run at a time
  const load = useMemo(
    () =>
      coalesce(async () => {
        await Promise.all([
          api.worktreeSummaries(card.repoPath).then((l) => (setList(l), setError("")), (e) => setError(api.errorText(e))),
          api.branches(card.repoPath).then(setBranchList, () => setBranchList([])),
        ]);
      }),
    [card.repoPath],
  );
  const { busy, run } = useAction(load);

  const paths = list?.filter((s) => !s.worktree.missing).map((s) => s.worktree.path).join("\n") ?? "";
  // watchers outlive renders; they read the newest list for branch names
  const latest = useRef(list);
  latest.current = list;
  useEffect(() => {
    load();
    const stops = paths.split("\n").filter(Boolean).map((p) =>
      api.watchWorktree(p, (refs) => {
        if (!refs) activity.changed(p, Date.now(), latest.current?.find((s) => s.worktree.path === p)?.worktree.branch ?? undefined);
        load();
      }),
    );
    window.addEventListener("focus", load);
    return () => {
      stops.forEach((stop) => stop());
      window.removeEventListener("focus", load);
    };
  }, [load, paths]);

  const [{ idleMinutes }] = useSettings();
  useActivity(undefined, 0);
  const fetchError = useFetchError(card.repoPath);
  const now = Date.now();

  const openChanges = (s: WorktreeSummary) => {
    markTip("click-worktree");
    if (pickWorktree(card.id, s.worktree.path)) return;
    markSeen(s.worktree.path);
    openCard({ kind: "changes", repoId: card.repoId, repoName: card.repoName, repoPath: card.repoPath, worktree: s.worktree.path }, card.id);
  };

  const withChanges = list?.filter((s) => s.changed > 0 && !s.worktree.missing) ?? [];
  const main = list?.find((s) => s.worktree.is_main)?.worktree.path;
  const locked = Boolean(busy);
  const idle = (path: string) => activity.idle(path, now, idleMinutes * 60_000);

  /** Deletes a linked worktree's folder (its branch stays). Its terminals end first so Windows lets
   * go of the folder; the cards working in it close once it is gone. A Changes spot stays, as it moves on
   * to another worktree by itself, but its shell in this folder ends. */
  const removeWorktree = async (s: WorktreeSummary, name: string) => {
    const w = s.worktree;
    if (s.changed > 0) {
      toast.fail(`"${name}" has ${s.changed} uncommitted or new file${s.changed === 1 ? "" : "s"}`, "Commit, stash or discard them before deleting it");
      return;
    }
    const cards = flow.getNodes().filter(isCardNode).map((n) => n.data.card);
    const closing = cardsIn(cards, w.path).filter((c) => c.id !== card.id && !c.spot);
    const spotShells = cards.filter((c) => c.spot).map((c) => shellKey(c, w.path));
    const running = (await Promise.all(spotShells.map(hasShell))).some(Boolean);
    const listed = closing.map((c) => `${KIND_NAME[c.kind]}${c.kind === "terminal" ? ` · ${c.repoName}` : ""}`);
    if (running) listed.push("The terminal opened here from the Changes spot");
    if (!(await confirm(removeWorktreeConfirm(w.path, name, listed)))) return;
    await Promise.all([...closing.map((c) => c.id), ...spotShells].map(closeTerminal));
    if (await run("Deleting", () => api.removeWorktree(card.repoPath, w.path))) closing.forEach((c) => removeCard(c.id));
  };
  const terminal = useCardTerminal(card, main, "Terminal in the main folder");
  useEffect(() => list?.forEach((s) => reportChanged(s.worktree.path, s.changed)), [list]);
  const anyIdle = (list ?? []).some((s) => idle(s.worktree.path));
  useReportNeeds(card.id, cardNeeds("worktrees", { changed: withChanges.length, idle: anyIdle }));

  return (
    <>
      <CardHeader
        id={card.id}
        kind="worktrees"
        title="Worktrees"
        repo={{ name: card.repoName, path: card.repoPath }}
        pill={statePill({ changed: 0, idle: anyIdle, conflicts: 0 })}
        menu={[
          { kind: "item", label: "Refresh", icon: RefreshCw, run: () => load() },
          { kind: "item", label: "Fetch all worktrees", icon: Download, disabled: locked ? BUSY : undefined, run: () => void run("Fetching", () => api.fetchRemotes(card.repoPath)) },
          ...(inRepo ? [] : [{ kind: "item", label: "Open all with changes", icon: Layers, disabled: withChanges.length ? undefined : "No worktree has changes", run: () => withChanges.forEach(openChanges) } as MenuItem]),
        ]}
      >
        {terminal.button}
        <IconButton label="Refresh" icon={RefreshCw} onClick={() => load()} />
      </CardHeader>
      <div className="wt-tools nodrag">
        <button type="button" className="btn" aria-expanded={creating} onClick={() => setCreating(!creating)}>
          <Icon name="ci-add" />
          New worktree
        </button>
        {/* a repo group shows one worktree at a time in its spot */}
        {!inRepo && (
          <button type="button" className="btn ghost" disabled={withChanges.length === 0} onClick={() => withChanges.forEach(openChanges)}>
            <Icon name="ci-layers" />
            Open the {withChanges.length} with changes
          </button>
        )}
      </div>
      <div className="card-body nodrag nowheel">
        <Drawn>
        {creating && (
          <NewWorktree
            repoPath={card.repoPath}
            branches={branchList}
            busy={locked}
            onCreate={(path, branch, from) =>
              run("Creating", () => api.createWorktree(card.repoPath, path, branch, from)).then((ok) => ok && setCreating(false))
            }
          />
        )}
        {showTip && <TipCallout id="click-worktree" className="inline">Click a worktree to see its changes beside it.</TipCallout>}
        {error && <p className="error">{error}</p>}
        {fetchError && <p className="muted">{fetchError}</p>}
        {!list && !error && <p className="muted">Loading…</p>}
        {list?.map((s) => {
          const w = s.worktree;
          const name = w.branch ?? `detached ${w.head.slice(0, 7)}`;
          const free = branchList.filter((b) => !b.checked_out_at);
          return (
            <div key={w.path} className={`wt${inSpot === w.path ? " in-spot" : ""}`}>
              <Tooltip label={rowTip(s, idle(w.path), idleMinutes, onBoard.has(w.path))}>
              <button type="button" className="wt-open" disabled={w.missing} onClick={() => openChanges(s)} aria-label={`Open changes of ${name}`}>
                <Icon name="ci-git-branch" />
                <span>
                  <span className="b">{name}</span>
                  <span className="f">
                    <span className="folder">{folderName(w.path, main)}</span>
                    {w.is_main && <span className="here">Original checkout</span>}
                    {w.locked && <span className="here">locked</span>}
                    {w.missing && <span className="here bad">folder missing</span>}
                    {onBoard.has(w.path) && <span className="onboard"><i aria-hidden /><span className="word">on board</span></span>}
                  </span>
                </span>
                <span className="right num">
                  {inRepo && <WtState state={state.get(w.path)?.state ?? "quiet"} />}
                  {inRepo && <span className={s.changed ? undefined : "zero"}>{s.changed}<span className="word"> changed</span></span>}
                  {!inRepo && idle(w.path) && <span className="pill done">Done?</span>}
                  {!inRepo && s.changed > 0 && <span className="pill changes">{s.changed} changed</span>}
                  {s.ahead > 0 && <span>↑{s.ahead}</span>}
                  {s.behind > 0 && <span>↓{s.behind}</span>}
                  {!inRepo && activity.lastChange(w.path) !== null && <span>{ago(activity.lastChange(w.path)! / 1000, now / 1000, "short")}</span>}
                </span>
              </button>
              </Tooltip>
              {!w.missing && (
                <span className="wt-act">
                  <Button size="sm" onClick={() => openChanges(s)}>Open</Button>
                  <MenuButton
                    className="k-ibtn k-s24"
                    label={`More for ${name}`}
                    items={[
                      { kind: "item", label: "Open in editor", icon: SquarePen, run: () => void run("Opening", () => api.openInEditor(w.path, "")) },
                      { kind: "item", label: "Reveal in Explorer", icon: FolderOpen, run: () => void run("Opening", () => revealItemInDir(w.path.replace(/\//g, "\\"))) },
                      { kind: "item", label: "Terminal here", icon: SquareTerminal, run: () => openCard({ kind: "terminal", repoId: `folder:${w.path}`, repoName: baseName(w.path), repoPath: w.path }, card.id) },
                      { kind: "item", label: "Copy path", icon: Copy, run: () => void run("Copying", () => navigator.clipboard.writeText(w.path)) },
                      {
                        kind: "sub", label: "Switch branch", icon: GitBranch,
                        items: free.length
                          ? free.map((b): MenuItem => ({ kind: "item", label: b.name, disabled: locked ? BUSY : undefined, run: () => void run("Switching", () => api.switchBranch(w.path, b.name), b.name) }))
                          : [{ kind: "item", label: "No free branches", disabled: true, run: () => {} }],
                      },
                      ...(w.is_main ? [] : [
                        { kind: "sep" } as MenuItem,
                        { kind: "item", label: "Delete…", icon: Trash2, danger: true, tip: "Deletes this worktree's folder; the branch stays", disabled: locked ? BUSY : undefined, run: () => void removeWorktree(s, name) } as MenuItem,
                      ]),
                    ]}
                  >
                    <Ellipsis size={16} strokeWidth={1.75} aria-hidden />
                  </MenuButton>
                </span>
              )}
            </div>
          );
        })}
        </Drawn>
      </div>
      {terminal.panel}
    </>
  );
}

function NewWorktree({ repoPath, branches, busy, onCreate }: {
  repoPath: string; branches: Branch[]; busy: boolean; onCreate: (path: string, branch: string, from: string | null) => void;
}) {
  const [branch, setBranch] = useState("");
  const [from, setFrom] = useState("");
  const [path, setPath] = useState("");
  const existing = branches.find((b) => b.name === branch);
  const suggested = `${repoPath.replace(/[\\/]+$/, "")}-worktrees/${branch.replace(/[^\w.-]+/g, "-")}`;

  return (
    <div className="form wt-new">
      <label>Branch
        <input value={branch} list="wt-branches" placeholder="new or existing branch" onChange={(e) => setBranch(e.target.value)} />
        <datalist id="wt-branches">
          {branches.filter((b) => !b.checked_out_at).map((b) => <option key={b.name} value={b.name} />)}
        </datalist>
      </label>
      {!existing && branch && (
        <label>Start from
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">current commit (HEAD)</option>
            {branches.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
          </select>
        </label>
      )}
      <label>Folder
        <input value={path || (branch ? suggested : "")} onChange={(e) => setPath(e.target.value)} />
      </label>
      <button
        type="button"
        className="btn primary"
        disabled={busy || !branch.trim()}
        onClick={() => onCreate(path || suggested, branch.trim(), existing ? null : from || "HEAD")}
      >
        {existing ? "Check out in new folder" : "Create branch and folder"}
      </button>
    </div>
  );
}
