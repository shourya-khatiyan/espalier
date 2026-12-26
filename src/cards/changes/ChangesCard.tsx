/** Changed files of one worktree with every action of VS Code's Source Control view. */
import { useCardTerminal } from "../terminal/useCardTerminal";
import { commitAllowed, primaryAction } from "../logic/primaryAction";
import { pressable } from "../../ui/pressable";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import * as api from "../../api";
import type { Card, FileEntry, Side, Stash } from "../../types";
import { useBoard } from "../../board/context";
import { useFloats } from "../../floats/context";
import { CardHeader } from "../../board/CardHeader";
import { FileList } from "../../ui/FileList";
import { Icon } from "../../ui/Icon";
import { alert, askName, confirm, IconButton, MenuButton, Tooltip, useContextMenu, type MenuItem } from "../../ui/kit";
import { amendPushedConfirm, commitAllConfirm, discardConfirm, dropStashConfirm, undoCommitConfirm } from "../confirms";
import { ArrowUp, Check, ChevronDown, FileText, Minus, Pin, Plus, RefreshCw, Undo2, X, type LucideIcon } from "lucide-react";
import { visiblePaths, type Sort } from "../../ui/fileTree";
import { useRepoStatus } from "../useRepoStatus";
import { useAction } from "../useAction";
import { markSeen, unseen } from "../logic/seen";
import { commitAllPaths } from "../logic/commitAll";
import { select } from "../logic/selection";
import { loadHistory, rememberMessage } from "../logic/messageHistory";
import { changesMenu, commitMenu, rowMenu, type CommitMode } from "./menus";
import { useActivity } from "../../board/activity";
import { draftOf, withDraft } from "../logic/drafts";
import { useSettings } from "../../board/settings";
import { reportChanged, statePill, useReportNeeds } from "../../board/needs";
import { Drawn } from "../../board/Drawn";


const DRAFTS_KEY = "espalier.messages";

/** Draft commit messages survive closing the app and the window being rebuilt from the tray. */
const savedDraft = (worktree: string) => draftOf(localStorage.getItem(DRAFTS_KEY), worktree);
function saveDraft(worktree: string, text: string) {
  let all: Record<string, string> = {};
  try {
    all = JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}") ?? {};
  } catch {
    // broken text is replaced
  }
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(withDraft(all, worktree, text)));
}

/** Both sides of a rename, so unstaging puts the old name back too. */
const pathsOf = (files: FileEntry[]) => files.flatMap((f) => (f.orig_path ? [f.path, f.orig_path] : [f.path]));

type SectionId = "conflicts" | "staged" | "changes";

/** Changed files of one worktree, with the Source Control actions. */
export function ChangesCard({ card }: { card: Card }) {
  const worktree = card.worktree!;
  const { status, error, refresh } = useRepoStatus(worktree);
  const [stashes, setStashes] = useState<Stash[]>([]);
  const [message, setMessage] = useState(() => savedDraft(worktree));
  const [recall, setRecall] = useState(-1);
  // discards that can still be undone, newest last
  const [undos, setUndos] = useState<{ id: string; count: number }[]>([]);
  const undo = undos[undos.length - 1];
  const [selected, setSelected] = useState<{ section: SectionId; paths: Set<string>; anchor: string | null }>({ section: "changes", paths: new Set(), anchor: null });
  const [shut, setShut] = useState<Set<string>>(() => new Set(["stashes"]));
  const [rowCtx, openRowCtx] = useContextMenu();
  const body = useRef<HTMLDivElement>(null);
  const { updateCard, markSeen: touched, pinSpot } = useBoard();
  const terminal = useCardTerminal(card, worktree, "Terminal in this worktree");
  const floats = useFloats();
  const [settings] = useSettings();
  const view = card.view ?? (settings.treeByDefault ? "tree" : "list");
  const sort: Sort = card.sort ?? "path";
  const counts = card.counts ?? settings.counts;
  const { idle } = useActivity(worktree, settings.idleMinutes * 60_000);

  const loadStashes = () => api.stashList(worktree).then(setStashes, () => setStashes([]));
  const { busy, run } = useAction(() => {
    refresh();
    loadStashes();
  }, status?.branch ?? undefined);
  useEffect(() => {
    loadStashes();
  }, [worktree, status]);

  const changeMessage = (text: string) => {
    setMessage(text);
    setRecall(-1);
    saveDraft(worktree, text);
  };

  const all = status ? [...status.conflicts, ...status.staged, ...status.changes] : [];
  // the first look at a worktree counts as seen; later edits get a dot until opened
  useEffect(() => {
    if (status && !card.seen) updateCard(card.id, { seen: markSeen({}, all) });
  }, [status, card.seen]);
  const fresh = card.seen ? unseen(card.seen, all) : new Set<string>();
  const markAllSeen = () => updateCard(card.id, { seen: markSeen({}, all) });

  const lists: Record<SectionId, FileEntry[]> = useMemo(
    () => ({ conflicts: status?.conflicts ?? [], staged: status?.staged ?? [], changes: status?.changes ?? [] }),
    [status],
  );
  const picked = (section: SectionId) => lists[section].filter((f) => selected.section === section && selected.paths.has(f.path));

  // the diff panel steps through files after this render, so it reads the newest lists
  const latestLists = useRef(lists);
  latestLists.current = lists;
  /** Shows `file` of section `id` in the diff panel, with that section's files to step through and its actions. */
  const open = (file: FileEntry, id: SectionId) => {
    const inSection = latestLists.current[id];
    floats.show({
      kind: "diff", target: { worktree, path: file.path, side: sideOf(id) }, from: card.id, stat: { added: file.added, deleted: file.deleted }, code: file.code,
      files: visiblePaths(inSection, view, sort, new Set(), Infinity),
      live: () => visiblePaths(latestLists.current[id], view, sort, new Set(), Infinity),
      go: (path) => {
        const f = latestLists.current[id].find((x) => x.path === path);
        if (f) open(f, id);
      },
      worktreeLabel: status?.branch ?? card.branch ?? card.repoName,
      act: id === "staged"
        ? { unstage: () => unstage([file]) }
        : { stage: () => stage([file]), ...(id === "changes" ? { discard: () => doDiscard([file]) } : {}) },
    });
    updateCard(card.id, { seen: markSeen(card.seen ?? {}, all.filter((f) => f.path === file.path), all) });
  };
  const edit = (file: FileEntry) => run("Opening", () => api.openInEditor(worktree, file.path));
  const full = (rel: string) => `${worktree.replace(/[\\/]+$/, "")}/${rel}`.replace(/\//g, "\\");
  const reveal = (rel: string) => run("Opening", () => revealItemInDir(rel ? full(rel) : worktree.replace(/\//g, "\\")));
  const copy = (text: string) => run("Copying", () => navigator.clipboard.writeText(text));

  const stage = (files: FileEntry[]) => run("Staging", () => api.stage(worktree, files.map((f) => f.path)));
  const unstage = (files: FileEntry[]) => run("Unstaging", () => api.unstage(worktree, pathsOf(files)));

  const doCommit = async (mode: CommitMode) => {
    if (!status) return;
    const amend = mode === "amend" || mode === "amend-staged";
    if (amend && (await api.headIsPushed(worktree))) {
      if (!(await confirm(amendPushedConfirm))) return;
    }
    const stageAll = mode !== "amend-staged" && status.staged.length === 0 && status.changes.length > 0;
    const toStage = stageAll ? commitAllPaths(status) : [];
    if (typeof toStage === "string") return void alert({ title: "Cannot commit all", body: toStage });
    if (stageAll) {
      const untracked = status.changes.filter((f) => f.code === "U").map((f) => f.path);
      if (!(await confirm(commitAllConfirm(status.changes.length, untracked)))) return;
    } else if (!amend && status.staged.length === 0) {
      return;
    }
    const text = message;
    await run(amend ? "Amending" : "Committing", async () => {
      if (toStage.length) await api.stage(worktree, toStage);
      const out = await api.commit(worktree, text, amend);
      rememberMessage(card.repoId, text);
      changeMessage("");
      if (mode === "push") return `${out}\n${await api.push(worktree)}`;
      if (mode === "sync") return `${out}\n${await api.sync(worktree)}`;
      return out;
    });
  };

  /** Discards `files` after asking; resolves true when they were discarded. */
  const doDiscard = async (files: FileEntry[]) => {
    if (files.length === 0) return false;
    if (!(await confirm(discardConfirm(files)))) return false;
    return run("Discarding", async () => {
      const id = await api.discard(worktree, files.map(({ path, fingerprint }) => ({ path, fingerprint })));
      setUndos((list) => [...list, { id, count: files.length }]);
    });
  };

  const dropStash = async (s: Stash) => {
    if (await confirm(dropStashConfirm(s.message))) await run("Dropping", () => api.stashDrop(worktree, s.index, s.oid));
  };

  const undoCommit = async () => {
    if (await confirm(undoCommitConfirm)) await run("Undoing", () => api.undoLastCommit(worktree));
  };

  const createBranch = async () => {
    const taken = (await api.branches(card.repoPath).catch(() => [])).map((b) => b.name);
    const name = await askName({
      title: "New branch", label: "Branch name", placeholder: "fix/short-name", hint: "Made from the current commit, then switched to.", confirmLabel: "Create branch",
      check: (n) => {
        const t = n.trim();
        if (!t) return "Type a name";
        if (/\s/.test(t)) return "Use - instead of spaces";
        return taken.includes(t) ? `A branch called "${t}" already exists` : null;
      },
    });
    if (name) void run("Creating branch", () => api.createBranch(worktree, name, true));
  };

  const switchBranch = async () => {
    const at = body.current?.getBoundingClientRect();
    if (!at) return;
    const list = await api.branches(card.repoPath).catch(() => []);
    const here = status?.branch;
    const items: MenuItem[] = list.length
      ? list.map((b) => ({
          kind: "item",
          label: b.name,
          checked: b.name === here,
          disabled: b.checked_out_at && b.name !== here ? "Checked out in another worktree" : undefined,
          run: () => void (b.name !== here && run("Switching", () => api.switchBranch(worktree, b.name), b.name)),
        }))
      : [{ kind: "item", label: "No branches found", disabled: true, run: () => {} }];
    openRowCtx({ x: at.left + 12, y: at.top }, items);
  };

  const latest = stashes[0];
  const locked = Boolean(busy);
  const hasChanges = (status?.changes.length ?? 0) > 0;
  const hasStaged = (status?.staged.length ?? 0) > 0;
  const more = changesMenu({
    locked, hasChanges, hasStaged, hasStashes: stashes.length > 0, view, sort, fresh: fresh.size,
    sync: () => run("Syncing", () => api.sync(worktree)),
    pull: () => run("Pulling", () => api.pull(worktree)),
    pullRebase: () => run("Pulling", () => api.pullRebase(worktree)),
    push: () => run("Pushing", () => api.push(worktree)),
    fetch: () => run("Fetching", () => api.fetchRemotes(worktree)),
    fetchPrune: () => run("Fetching", () => api.fetchPrune(worktree)),
    stageAll: () => stage(lists.changes),
    unstageAll: () => unstage(lists.staged),
    discardAll: () => doDiscard(lists.changes),
    undoCommit,
    stash: () => run("Stashing", () => api.stashPush(worktree, message, false)),
    stashUntracked: () => run("Stashing", () => api.stashPush(worktree, message, true)),
    stashStaged: () => run("Stashing", () => api.stashStaged(worktree, message)),
    applyLatest: () => latest && run("Applying", () => api.stashApply(worktree, latest.oid)),
    popLatest: () => latest && run("Popping", () => api.stashPop(worktree, latest.index, latest.oid)),
    createBranch: () => void createBranch(),
    switchBranch: () => void switchBranch(),
    setView: (v) => updateCard(card.id, { view: v }),
    setSort: (s) => updateCard(card.id, { sort: s }),
    reveal: () => reveal(""),
    openFolder: () => run("Opening", () => api.openInEditor(worktree, "")),
    markSeen: markAllSeen,
  });

  const onSelect = (section: SectionId) => (file: FileEntry, mods: { ctrl: boolean; shift: boolean }, shown: string[]) => {
    const base = selected.section === section ? selected : { paths: new Set<string>(), anchor: null };
    const next = select(base.paths, shown, file.path, mods, base.anchor);
    setSelected({ section, paths: next.sel, anchor: next.anchor });
  };
  const selectAll = (section: SectionId) => setSelected({ section, paths: new Set(lists[section].map((f) => f.path)), anchor: null });

  const sideOf = (section: SectionId): Side => (section === "staged" ? "staged" : "unstaged");
  const onRowMenu = (section: SectionId) => (e: MouseEvent, file: FileEntry) => {
    const inSel = selected.section === section && selected.paths.has(file.path);
    const files = inSel ? picked(section) : [file];
    if (!inSel) setSelected({ section, paths: new Set([file.path]), anchor: file.path });
    const one = files[0];
    openRowCtx(e, rowMenu({
      section, count: files.length, locked,
      openChanges: () => open(one, section),
      openFile: () => edit(one),
      stage: () => stage(files),
      unstage: () => unstage(files),
      discard: () => doDiscard(files),
      copyPath: () => copy(full(one.path)),
      copyRelative: () => copy(one.path),
      reveal: () => reveal(one.path),
      ignore: () => run("Ignoring", () => api.addToGitignore(worktree, one.path)),
      selectAll: () => selectAll(section),
    }));
  };

  const onKeys = (section: SectionId) => (e: KeyboardEvent) => {
    const files = picked(section);
    if (e.key === "a" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      selectAll(section);
    } else if (files.length === 0 || locked) {
      return;
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (files.length === 1) edit(files[0]);
    } else if (e.key === " ") {
      e.preventDefault();
      if (section === "staged") unstage(files);
      else if (section === "changes") stage(files);
    } else if (e.key === "Delete" && section === "changes") {
      e.preventDefault();
      doDiscard(files);
    }
  };

  const buttons = (section: SectionId) => (file: FileEntry) => (
    <>
      <IconButton size={24} label="Open file" shortcut="Enter" icon={FileText} onClick={() => edit(file)} />
      {section === "changes" && <IconButton size={24} label="Discard changes" shortcut="Del" icon={Undo2} danger disabled={locked} onClick={() => doDiscard([file])} />}
      <span className="vsep" aria-hidden />
      {section === "staged" ? (
        <IconButton size={24} label="Unstage changes" shortcut="Space" icon={Minus} disabled={locked} onClick={() => unstage([file])} />
      ) : (
        <IconButton size={24} label={section === "conflicts" ? "Mark resolved (stage)" : "Stage changes"} shortcut="Space" icon={Plus} disabled={locked} onClick={() => stage([file])} />
      )}
    </>
  );

  const toggleShut = (id: string) =>
    setShut((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const section = (id: SectionId, title: string, head: { label: string; icon: LucideIcon; danger?: boolean; run: () => void }[]) => {
    const files = lists[id];
    if (files.length === 0) return null;
    const closed = shut.has(id);
    return (
      <div className="flist" tabIndex={0} onKeyDown={onKeys(id)} aria-label={title}>
        <div className="sec" aria-expanded={!closed} {...pressable(() => toggleShut(id))}>
          <Icon name={closed ? "ci-chevron-right" : "ci-chevron-down"} size={14} />
          {title}
          <span className="hov" onClick={(e) => e.stopPropagation()}>
            {head.map((h) => (
              <IconButton key={h.label} size={24} label={h.label} icon={h.icon} danger={h.danger} disabled={locked} onClick={h.run} />
            ))}
          </span>
          <span className="count num">{files.length}</span>
        </div>
        {!closed && (
          <FileList
            files={files}
            view={view}
            sort={sort}
            showCounts={counts}
            label={title}
            selection={selected.section === id ? selected.paths : new Set()}
            fresh={fresh}
            renderButtons={buttons(id)}
            onOpen={(f) => open(f, id)}
            onSelect={onSelect(id)}
            onContextMenu={onRowMenu(id)}
          />
        )}
      </div>
    );
  };

  const onMessageKeys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && e.ctrlKey) {
      e.preventDefault();
      if (!locked && allowed.ok) void doCommit("commit");
      return;
    }
    // Up and Down walk earlier messages, but only while the box is empty or showing one of them
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && (message === "" || recall >= 0)) {
      const history = loadHistory(card.repoId);
      const next = recall + (e.key === "ArrowUp" ? 1 : -1);
      if (next >= history.length || next < -1) return;
      e.preventDefault();
      const text = next === -1 ? "" : history[next];
      setMessage(text);
      saveDraft(worktree, text);
      setRecall(next);
    }
  };

  const branch = status ? (status.branch ?? `detached ${status.head?.slice(0, 7) ?? ""}`) : card.branch ?? "";
  const total = lists.conflicts.length + lists.staged.length + lists.changes.length;
  const primary = primaryAction(status ?? null, message);
  const pill = statePill({ changed: total, idle, conflicts: lists.conflicts.length });
  const allowed = commitAllowed(message, lists.staged.length, lists.changes.length + lists.conflicts.length);
  useReportNeeds(card.id, pill.tone);
  useEffect(() => void (status && reportChanged(worktree, total)), [status, worktree, total]);
  // the branch is kept on the card for its far-zoom face and the palette
  useEffect(() => void (status?.branch && status.branch !== card.branch && updateCard(card.id, { branch: status.branch })), [status?.branch]);

  return (
    <>
      <CardHeader
        id={card.id}
        kind="changes"
        title={branch || card.repoName}
        repo={{ name: card.repoName, path: card.repoPath }}
        pill={pill}
        badges={
          status?.upstream && (status.behind > 0 || status.ahead > 0) && (
            <span className="sync num" title={`${status.behind} to pull, ${status.ahead} to push`}>
              {status.behind > 0 && <span>↓<b>{status.behind}</b></span>}
              {status.ahead > 0 && <span>↑<b>{status.ahead}</b></span>}
            </span>
          )
        }
        menu={more}
      >
        {card.spot && <IconButton label="Pin as its own card" icon={Pin} onClick={() => pinSpot(card.id)} />}
        {terminal.button}
        <IconButton label="Refresh" icon={RefreshCw} onClick={refresh} />
      </CardHeader>
      <div
        ref={body}
        className={`card-body nodrag nowheel${settings.alwaysShowButtons ? " always-actions" : ""}`}
        onPointerDown={() => touched(worktree)}
        onFocus={() => touched(worktree)}
      >
        <Drawn>
        <div className="commit">
          <textarea
            className="msg"
            value={message}
            rows={Math.min(6, Math.max(1, message.split("\n").length))}
            placeholder="Commit message"
            aria-label="Commit message"
            onChange={(e) => changeMessage(e.target.value)}
            onKeyDown={onMessageKeys}
          />
          <div className="split">
            {primary.kind === "commit" ? (
              <button type="button" className="btn primary" disabled={locked || !status || !allowed.ok} onClick={() => doCommit("commit")}>
                <Icon name="ci-check" />
                {busy || "Commit"}
                {!busy && <kbd className="kbd">Ctrl+Enter</kbd>}
              </button>
            ) : primary.kind === "sync" ? (
              <Tooltip label={`Pull ${primary.behind} and push ${primary.ahead} commit(s)`}>
                <button type="button" className="btn primary" disabled={locked} onClick={() => run("Syncing", () => api.sync(worktree))}>
                  <Icon name="ci-sync" />
                  {busy || <>Sync changes{primary.behind > 0 && ` ${primary.behind}↓`}{primary.ahead > 0 && ` ${primary.ahead}↑`}</>}
                </button>
              </Tooltip>
            ) : (
              <Tooltip label={`Push "${branch}" to origin and track it`}>
                <button type="button" className="btn primary" disabled={locked} onClick={() => run("Publishing", () => api.push(worktree))}>
                  <Icon name="ci-cloud-upload" />
                  {busy || "Publish branch"}
                </button>
              </Tooltip>
            )}
            <MenuButton className="btn caret" label="More commit actions" items={commitMenu(doCommit, locked, hasStaged, Boolean(status?.head))}>
              <ChevronDown size={14} aria-hidden />
            </MenuButton>
          </div>
          {primary.kind === "commit" && status && !allowed.ok && !busy && <p className="commit-hint">{allowed.hint}</p>}
        </div>
        <div className="listbar">
          <span>{status ? (total ? `${total} changed` : "No changes") : ""}</span>
          <span className="spacer" />
          <MenuButton
            className="k-btn k-ghost k-sm"
            label="View options"
            tooltip={false}
            items={[
              { kind: "item", label: "View as list", checked: view === "list", run: () => updateCard(card.id, { view: "list" }) },
              { kind: "item", label: "View as tree", checked: view === "tree", run: () => updateCard(card.id, { view: "tree" }) },
              { kind: "sep" },
              { kind: "item", label: "Show line counts", checked: counts, run: () => updateCard(card.id, { counts: !counts }) },
            ]}
          >
            View
            <ChevronDown size={14} aria-hidden />
          </MenuButton>
        </div>
        {undo && (
          <div className="undo-bar">
            <span>Discarded {undo.count} file(s).{undos.length > 1 && ` ${undos.length - 1} earlier discard(s) can be undone after.`}</span>
            <button type="button" className="btn ghost" disabled={locked} onClick={() => run("Restoring", () => api.undoDiscard(undo.id)).then((ok) => ok && setUndos((list) => list.slice(0, -1)))}>
              Undo
            </button>
            <IconButton size={24} label="Hide" icon={X} onClick={() => setUndos([])} />
          </div>
        )}
        {error && <p className="error">{error}</p>}
        {!status && !error && <p className="muted">Loading…</p>}
        {status && (
          <>
            {section("conflicts", "Merge changes", [{ label: "Stage all (mark resolved)", icon: Plus, run: () => stage(lists.conflicts) }])}
            {section("staged", "Staged changes", [{ label: "Unstage all changes", icon: Minus, run: () => unstage(lists.staged) }])}
            {section("changes", "Changes", [
              { label: "Discard all changes", icon: Undo2, danger: true, run: () => doDiscard(lists.changes) },
              { label: "Stage all changes", icon: Plus, run: () => stage(lists.changes) },
            ])}
            {stashes.length > 0 && (
              <div className="flist">
                <div className="sec" aria-expanded={!shut.has("stashes")} {...pressable(() => toggleShut("stashes"))}>
                  <Icon name={shut.has("stashes") ? "ci-chevron-right" : "ci-chevron-down"} size={14} />
                  Stashes
                  <span className="count num">{stashes.length}</span>
                </div>
                {!shut.has("stashes") && stashes.map((s) => (
                  <div key={s.oid} className="row stash" title={s.message}>
                    <Icon name="ci-git-stash" />
                    <span className="name">{s.message}</span>
                    <span />
                    <span className="hov">
                      <IconButton size={24} label="Apply stash" icon={Check} disabled={locked} onClick={() => run("Applying", () => api.stashApply(worktree, s.oid))} />
                      <IconButton size={24} label="Pop stash" icon={ArrowUp} disabled={locked} onClick={() => run("Popping", () => api.stashPop(worktree, s.index, s.oid))} />
                      <span className="vsep" aria-hidden />
                      <IconButton size={24} label="Drop stash" icon={X} danger disabled={locked} onClick={() => dropStash(s)} />
                    </span>
                    <span />
                    <span />
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        </Drawn>
      </div>
      {terminal.panel}
      {rowCtx}
    </>
  );
}
