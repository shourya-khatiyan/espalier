import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookMarked, LayoutGrid } from "lucide-react";
import { closeTerminal } from "../cards/terminal/termStore";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as pickFolder } from "@tauri-apps/plugin-dialog";
import { ReactFlow, ReactFlowProvider, useNodesState, useReactFlow, ViewportPortal } from "@xyflow/react";
import type { Card, CardKind, DiffTarget, SavedBoard, SavedBoards } from "../types";
import * as api from "../api";
import { boardNameError, EMPTY, freeName, readBoards } from "./boardStore";
import { SettingsDialog } from "./SettingsDialog";
import { TopBar } from "./TopBar";
import { BoardContext, type BoardActions } from "./context";
import { CardFrame } from "./CardFrame";
import { AddCardDialog } from "./AddCardDialog";
import { useBackground } from "./useBackground";
import { Icon } from "../ui/Icon";
import { alert, askName, Button, confirm, Dialog, toast } from "../ui/kit";
import { coalesce } from "../cards/logic/coalesce";
import { nextStep, summarize } from "../cards/summarize";
import type { Theme } from "../ui/theme";
import { GRID, tidy } from "./tidy";
import { FloatHost } from "../floats/FloatHost";
import { duration, fitAll, Grid, ZoomBar } from "./ZoomBar";
import { OffscreenArrows } from "./OffscreenArrows";
import { History, putBack, swapBack, takeOut } from "./history";
import { activity } from "./activity";
import { startTracker, trackerNow, useTrackerReady } from "./tracker";
import * as pendingFocus from "./pendingFocus";
import { loadPrefs, markTip, usePrefs } from "./prefs";
import { nextTip } from "./tips";
import { Welcome } from "./Welcome";
import {
  baseName, convertible, findRepoGroup, pickBoard, layoutRepoGroup, missingSlots, recentRepos, rememberRepo, repoGroupCards, repoGroupSize,
  slotOf, spotWorktree, type Slot,
} from "./repoGroup";
import { useSettings } from "./settings";
import { MAX_ZOOM, MIN_ZOOM, visibleShare, type View } from "./zoom";
import { GroupFrame } from "./GroupFrame";
import { guides, type Line, type Rect } from "./guides";
import { KIND_ICON } from "./needs";
import { Palette } from "./Palette";
import { cardLabel, type PaletteItem } from "./paletteRank";
import { SearchChanges } from "./SearchChanges";
import { Shortcuts } from "./Shortcuts";
import { GROUP_GAP, GROUP_HEADER, GROUP_PAD, groupByRepo, groupName } from "./groups";
import { freeSpot } from "./settle";
import {
  absolute, applyGroups, groupAt, inBox, isCardNode, isGroupNode, SIZES, toCard, toGroup, toGroupNode, toNode,
  type BoardNode, type CardNode, type GroupNode,
} from "./nodes";

export type { CardNode } from "./nodes";

const nodeTypes = { card: CardFrame, group: GroupFrame };

const newId = () => crypto.randomUUID();

/** Where each board's last view (pan and zoom) is kept, so the rebuilt window opens where it was. */
const VIEW_KEY = "espalier.view.";

/** Board `name`'s saved view, or null when there is none or it is broken. */
function savedView(name: string): View | null {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY + name) ?? "null");
    return v && [v.x, v.y, v.zoom].every(Number.isFinite) ? { x: v.x, y: v.y, zoom: v.zoom } : null;
  } catch {
    return null;
  }
}

/** The canvas nodes of a saved board, with its groups laid out. */
const loadBoard = (board: SavedBoard): BoardNode[] =>
  applyGroups([...(board.groups ?? []).map(toGroupNode), ...board.cards.map(toNode)]);

/** The board point under a mouse or touch event. */
const clientPoint = (e: MouseEvent | TouchEvent) => ("clientX" in e ? e : e.changedTouches[0]);

const box = (n: BoardNode) => ({ x: n.position.x, y: n.position.y, w: n.width ?? 0, h: n.height ?? 0 });
const INSIDE = { x: GROUP_PAD, y: GROUP_HEADER + GROUP_PAD };

/** The free spot in `group` nearest `near` (a place inside the group) for a card of `size`. */
const roomIn = (list: BoardNode[], group: string, size: { w: number; h: number }, near = INSIDE, except?: string) =>
  freeSpot(list.filter((n) => n.parentId === group && n.id !== except).map(box), size, near, GROUP_GAP, INSIDE);

/** A dropped card that only just overlaps others slides into the free spot nearby instead of
 * pushing them; dropped well on top of them, it stays and they move aside (in applyGroups). */
function nestle(list: BoardNode[], id: string): BoardNode[] {
  const node = list.find((n) => n.id === id);
  if (!node) return list;
  const others = list.filter((n) => n.id !== id && n.parentId === node.parentId && !n.hidden).map(box);
  const size = { w: node.width ?? 0, h: node.height ?? 0 };
  const spot = node.parentId ? freeSpot(others, size, node.position, GROUP_GAP, INSIDE) : freeSpot(others, size, node.position, GROUP_GAP);
  const reach = Math.max(120, Math.min(size.w, size.h) / 3);
  if (Math.hypot(spot.x - node.position.x, spot.y - node.position.y) > reach) return list;
  return list.map((n) => (n === node ? { ...n, position: spot } : n));
}

/** Moves a card into `group`: to `at` (inside the group) when dropped there, which pushes the others
 * aside, or else into the group's free space. */
const joinGroup = (list: BoardNode[], id: string, group: string, at?: { x: number; y: number }): BoardNode[] => {
  const card = list.find((n) => n.id === id);
  if (!card || !isCardNode(card)) return list;
  const g = list.find((n) => n.id === group);
  // a group still to get its first row layout places the card itself
  const pos = at ?? (g && isGroupNode(g) && g.data.group.free ? roomIn(list, group, { w: card.width ?? card.data.card.w, h: card.height ?? card.data.card.h }, INSIDE, id) : INSIDE);
  return list.map((n) => (n === card
    ? { ...card, parentId: group, position: pos, data: { card: { ...card.data.card, groupId: group, order: Infinity } } }
    : n));
};

/** Takes a card out of its group, leaving it at `at` on the board. */
const leaveGroup = (list: BoardNode[], id: string, at: { x: number; y: number }): BoardNode[] =>
  list.map((n) => (n.id === id && isCardNode(n)
    ? { ...n, parentId: undefined, hidden: false, className: undefined, position: at, data: { card: { ...n.data.card, groupId: undefined, order: undefined } } }
    : n));

function Canvas({ theme, choice, setTheme }: { theme: "dark" | "light"; choice: Theme; setTheme: (t: Theme) => void }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardNode>([]);
  const [adding, setAdding] = useState<{ group?: string; kind?: CardKind } | null>(null);
  const [settings, setSettings] = useState(false);
  const [panel, setPanel] = useState<"palette" | "repos" | "search" | "keys" | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [saved, setSaved] = useState<SavedBoards | null>(null);
  // cards just opened or asked for, that get an arrow while they are off screen
  const [pointing, setPointing] = useState<string[]>([]);
  const point = (id: string) => setPointing((ids) => (ids.includes(id) ? ids : [...ids, id]));
  const unpoint = useCallback((done: string[]) => setPointing((ids) => ids.filter((id) => !done.includes(id))), []);
  const flow = useReactFlow();
  const nodesNow = useRef(nodes);
  nodesNow.current = nodes;
  // undo and redo of adding and removing cards, per board, for this session
  const history = useRef(new History());
  const boardName = useRef("");
  boardName.current = saved?.current ?? "";
  const [asking, setAsking] = useState<string[] | null>(null);
  // the "closed · Undo" toast, so undoing another way can take it down
  const closedToast = useRef<string | number | null>(null);
  const undoRef = useRef<() => void>(() => {});
  const [prefs, changePrefs] = useSettings();
  const confirmClose = useRef(prefs.confirmClose);
  confirmClose.current = prefs.confirmClose;
  const [noMore, setNoMore] = useState(false);
  /** Takes `ids` off the board as one undoable step. */
  const takeAway = useCallback((ids: string[], quiet = false) => {
    const { list, taken } = takeOut(nodesNow.current, ids);
    if (!taken.length) return;
    taken.forEach((t) => void closeTerminal(t.node.id));
    history.current.push(boardName.current, { removed: true, ids, taken });
    setNodes(applyGroups(list));
    if (!quiet) closedToast.current = toast.undo(taken.some(t => isGroupNode(t.node)) ? "Group closed" : ids.length > 1 ? `${ids.length} cards closed` : "Card closed", () => undoRef.current());
  }, [setNodes]);
  /** Undoes (or with `again`, redoes) the last add or remove on this board. */
  const step = useCallback((again: boolean) => {
    const s = again ? history.current.redo(boardName.current) : history.current.undo(boardName.current);
    if (!s) return;
    if ("swap" in s) {
      const now = nodesNow.current;
      const show = swapBack(s, now);
      // terminals of cards the swap takes away end, like closed cards
      now.filter((n) => !show.some((m) => m.id === n.id)).forEach((n) => void closeTerminal(n.id));
      setNodes(show);
    } else if (s.removed !== again) {
      // undoing a removal or redoing an add puts nodes back; the other two take them off
      const fresh = s.taken.filter((t) => !nodesNow.current.some((n) => n.id === t.node.id));
      setNodes(applyGroups(putBack(nodesNow.current, fresh), s.ids[0]));
    } else {
      const { list, taken } = takeOut(nodesNow.current, s.ids);
      s.taken = taken;
      taken.forEach((t) => void closeTerminal(t.node.id));
      setNodes(applyGroups(list));
    }
    if (closedToast.current !== null) toast.dismiss(closedToast.current);
    closedToast.current = null;
  }, [setNodes]);
  undoRef.current = () => step(false);
  const pane = useRef<HTMLDivElement>(null);
  // after a board's cards are set, show them all once they have been measured
  // after a board's cards are set and measured: its saved view, unless that shows under 80% of the cards; else fit
  const showSoon = (board: string) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const el = pane.current;
    if (!el) return;
    const v = savedView(board);
    const shown = flow.getNodes().filter((n) => !n.hidden);
    if (v && shown.length && visibleShare(v, el.getBoundingClientRect(), flow.getNodesBounds(shown)) >= 0.8) void flow.setViewport(v);
    else fitAll(flow, el, false);
  }));
  // a first card on a board still called "Board N" names the board after its repository
  const nameAfter = useRef((_repo: string) => {});
  // the board switch, for actions made before it is defined
  const switchRef = useRef((_name: string) => {});
  nameAfter.current = (repo) => {
    const current = latest.current ?? saved;
    if (!current || !/^Board \d+$/.test(current.current)) return;
    const name = freeName(current, repo);
    setSaved({ current: name, boards: current.boards.map((b) => (b.name === current.current ? { ...b, name } : b)) });
  };

  /** Adds `card` where it covers nothing. In a group: the free space nearest `beside` (or the group's
   * first free spot). On the board: right of `beside`, else below it, else the nearest free spot;
   * with no `beside`, right of everything. `into` puts it inside a repo group too. */
  const place = useCallback((list: BoardNode[], card: Omit<Card, "x" | "y">, beside?: BoardNode, into = false) => {
    const size = { w: card.w, h: card.h };
    // a repo group's slots are fixed, so cards opened from it go beside it, unless it was picked to add into
    const group = card.groupId ? list.find((n): n is GroupNode => n.id === card.groupId && isGroupNode(n) && (into || !n.data.group.repo)) : undefined;
    let at: { x: number; y: number };
    if (group) {
      const near = beside?.parentId === group.id ? { x: beside.position.x + (beside.width ?? 0) + GROUP_GAP, y: beside.position.y } : INSIDE;
      at = group.data.group.free ? roomIn(list, group.id, size, near) : INSIDE;
    } else {
      const top = list.filter((n) => !n.parentId && !n.hidden).map(box);
      const free = (p: { x: number; y: number }) => {
        const got = freeSpot(top, size, p, GROUP_GAP);
        return got.x === p.x && got.y === p.y;
      };
      if (beside) {
        const b = { ...absolute(beside, list), w: beside.width ?? 0, h: beside.height ?? 0 };
        const right = { x: b.x + b.w + GROUP_GAP, y: b.y };
        const below = { x: b.x, y: b.y + b.h + GROUP_GAP };
        at = free(right) ? right : free(below) ? below : freeSpot(top, size, right, GROUP_GAP);
      } else {
        at = freeSpot(top, size, { x: Math.max(0, ...top.map((t) => t.x + t.w + GRID)), y: 0 }, GROUP_GAP);
      }
    }
    return applyGroups([...list, toNode({ ...card, groupId: group?.id, order: undefined, ...at })], card.id);
  }, []);

  // groups for menus, as text so the actions only change when a group's name or repository does
  const groupKey = nodes.filter(isGroupNode).map((g) => {
    const repos = [...new Set(g.data.cards.map((c) => c.repoPath))];
    return [g.id, g.data.group.repo?.name ?? groupName(g.data.group, g.data.cards), g.data.group.repo?.path ?? (repos.length === 1 ? repos[0] : ""), g.data.group.repo ? "repo" : ""].join("\t");
  }).join("\n");

  const actions = useMemo<BoardActions>(() => {
    const add = (card: Omit<Card, "id" | "x" | "y" | "w" | "h">, from?: string) => {
      const [w, h] = SIZES[card.kind];
      const id = newId();
      point(id);
      history.current.push(boardName.current, { removed: false, ids: [id], taken: [] });
      if (!nodesNow.current.some(isCardNode)) nameAfter.current(card.repoName);
      setNodes((list) => {
        const beside = list.find((n) => n.id === from);
        // a card opened from a grouped card joins that group
        return place(list, { ...card, id, w, h, groupId: card.groupId ?? beside?.parentId }, beside, Boolean(card.groupId));
      });
    };
    const pulse = (id: string) => {
      const zoom = flow.getZoom();
      void flow.fitView({ nodes: [{ id }], minZoom: zoom, maxZoom: zoom, duration: duration() });
      const el = document.querySelector(`.react-flow__node[data-id="${id}"] > .card`);
      if (!el) return;
      el.classList.remove("pulse");
      // a reflow restarts the flash when it is asked for again
      void (el as HTMLElement).offsetWidth;
      el.classList.add("pulse");
      setTimeout(() => el.classList.remove("pulse"), 600);
    };
    /** Flashes `el` the way `pulse` flashes a card. */
    const flash = (el: Element | null) => {
      if (!el) return;
      el.classList.remove("pulse");
      void (el as HTMLElement).offsetWidth;
      el.classList.add("pulse");
      setTimeout(() => el.classList.remove("pulse"), 600);
    };
    /** Centres group `id` once it is drawn and flashes it, or with `offer` its "Make this a repo group" button. */
    const showGroup = (id: string, offer = false) => setTimeout(() => {
      void flow.fitView({ nodes: [{ id }], maxZoom: 1, padding: 0.06, duration: duration() });
      flash(document.querySelector(`.react-flow__node[data-id="${id}"] ${offer ? ".group-offer" : ".group"}`));
    }, 150);
    /** The size for a new or reset repo group in the canvas as it is now. */
    const groupSize = () => repoGroupSize(pane.current?.getBoundingClientRect());
    /** Puts the first card of each slot of group `id` in its slot, for a group of `size`. */
    const fit = (list: BoardNode[], id: string, size: { w: number; h: number }): BoardNode[] => {
      const slots = layoutRepoGroup(size);
      const used = new Set<Slot>();
      return list.map((n) => {
        if (n.parentId !== id || !isCardNode(n)) return n;
        const slot = slotOf(n.data.card);
        if (!slot || used.has(slot)) return n;
        used.add(slot);
        const r = slots[slot];
        return { ...n, position: { x: r.x, y: r.y }, width: r.w, height: r.h, data: { card: { ...n.data.card, w: r.w, h: r.h } } };
      });
    };
    /** Adds a card for each slot repo group `g` is missing. */
    const fillSlots = (list: BoardNode[], g: GroupNode): BoardNode[] => {
      const missing = missingSlots(list.filter((n): n is CardNode => n.parentId === g.id && isCardNode(n)).map((n) => n.data.card));
      const added = repoGroupCards(g.data.group.repo!, g.id).filter((c) => missing.includes(c.kind as Slot));
      return [...list, ...added.map((c) => toNode({ ...c, id: newId() }))];
    };
    const groupNode = (list: BoardNode[], id: string | undefined) => list.find((n): n is GroupNode => n.id === id && isGroupNode(n));
    const spotOf = (list: BoardNode[], group: string | undefined) =>
      list.find((n): n is CardNode => isCardNode(n) && n.parentId === group && Boolean(n.data.card.spot));
    const setSpot = (spot: string, worktree: string | undefined) =>
      setNodes((list) => list.map((n) => (n.id === spot && isCardNode(n) && n.data.card.worktree !== worktree
        ? { ...n, data: { card: { ...n.data.card, worktree, seen: undefined } } }
        : n)));
    const markSeen = (worktree: string) => {
      activity.seen(worktree);
      void api.trackerSeen(worktree).catch(() => {});
      // remember it in the board file, so it is not "new" again after a restart
      const groups = new Set(trackerNow().filter((v) => v.path === worktree).flatMap((v) => v.boards.filter(([b]) => b === boardName.current).map(([, g]) => g)));
      if (!groups.size) return;
      setNodes((list) => {
        let changed = false;
        const next = list.map((n) => {
          if (!isGroupNode(n) || !groups.has(n.id) || n.data.group.seenWorktrees?.includes(worktree)) return n;
          changed = true;
          return { ...n, data: { ...n.data, group: { ...n.data.group, seenWorktrees: [...(n.data.group.seenWorktrees ?? []), worktree] } } };
        });
        return changed ? next : list;
      });
    };
    return {
      addCard: (card) => add(card),
      openCard: (card, from) => {
        const there = nodesNow.current.find((n) => isCardNode(n) && n.data.card.kind === card.kind && n.data.card.worktree === card.worktree && n.data.card.repoPath === card.repoPath);
        if (!there) return add(card, from);
        // the card exists already: adding it from a group moves it into that group
        if (card.groupId && there.parentId !== card.groupId) setNodes((list) => applyGroups(joinGroup(list, there.id, card.groupId!), there.id));
        // it stays where it is; the view moves to it
        pulse(there.id);
      },
      removeCard: (id) => takeAway([id], true),
      pulse,
      closeCards: (ids) => (confirmClose.current ? setAsking(ids) : takeAway(ids)),
      updateCard: (id, patch) =>
        setNodes((list) => {
          const next = list.map((n) => (n.id === id && isCardNode(n)
            ? { ...n, width: patch.w ?? n.width, height: patch.h ?? n.height, data: { card: { ...n.data.card, ...patch } } }
            : n));
          // a new size pushes aside what the card now covers
          return patch.w !== undefined || patch.h !== undefined ? applyGroups(next, id) : next;
        }),
      theme,
      pinDiff: (fromId, target: DiffTarget) =>
        setNodes((list) => {
          const source = list.find((n): n is CardNode => n.id === fromId && isCardNode(n));
          if (!source) return list;
          const open = list.find((n) => isCardNode(n) && n.data.card.source === fromId);
          if (open) {
            return list.map((n) => (n === open && isCardNode(n) ? { ...n, data: { card: { ...n.data.card, target } } } : n));
          }
          const [w, h] = SIZES.diff;
          const id = newId();
          point(id);
          const { repoId, repoName, repoPath, groupId } = source.data.card;
          // a diff from a grouped card goes into the same group, beside it
          return place(list, { id, kind: "diff", repoId, repoName, repoPath, source: fromId, target, groupId: source.parentId ?? groupId, w, h }, source);
        }),
      groups: groupKey ? groupKey.split("\n").map((l) => {
        const [id, name, repoPath, repo] = l.split("\t");
        return { id, name, repoPath: repoPath || undefined, repo: Boolean(repo) };
      }) : [],
      groupOf: (id) => nodesNow.current.find((n) => n.id === id)?.parentId,
      moveToGroup: (id, group) =>
        setNodes((list) => {
          const node = list.find((n) => n.id === id);
          if (!node) return list;
          const at = absolute(node, list);
          if (group === null) {
            const right = Math.max(0, ...list.filter((n) => !n.parentId).map((n) => n.position.x + (n.width ?? 0) + GRID));
            return applyGroups(leaveGroup(list, id, { x: right, y: 0 }));
          }
          if (group === "new") {
            const made = toGroupNode({ id: newId(), title: "", color: null, collapsed: false, x: at.x, y: at.y });
            return applyGroups(joinGroup([made, ...list], id, made.id));
          }
          return applyGroups(joinGroup(list, id, group), id);
        }),
      relayout: (anchor) => setNodes((list) => applyGroups(list, anchor)),
      addGroup: () =>
        setNodes((list) => {
          const right = Math.max(0, ...list.filter((n) => !n.parentId).map((n) => n.position.x + (n.width ?? 0) + GRID));
          return applyGroups([toGroupNode({ id: newId(), title: "", color: null, collapsed: false, x: right, y: 0 }), ...list]);
        }),
      updateGroup: (id, patch) =>
        // opening a collapsed group pushes aside what it now covers
        setNodes((list) => applyGroups(list.map((n) => (n.id === id && isGroupNode(n) ? { ...n, data: { ...n.data, group: { ...n.data.group, ...patch } } } : n)), id)),
      ungroup: (id) =>
        setNodes((list) => {
          let next = list;
          for (const n of list) if (n.parentId === id) next = leaveGroup(next, n.id, absolute(n, list));
          return applyGroups(next.filter((n) => n.id !== id));
        }),
      closeGroup: async (id) => {
        const kids = nodesNow.current.filter((n) => n.parentId === id).map((n) => n.id);
        if (kids.length && !(await confirm({ title: `Close the ${kids.length} cards in this group?`, body: "Your repositories are not touched.", confirmLabel: "Close cards" }))) return;
        takeAway([id]);
      },
      showAddCard: (group) => setAdding({ group }),
      openRepoGroup: async (path) => {
        let found: Awaited<ReturnType<typeof api.resolveFolder>>;
        try {
          found = await api.resolveFolder(path);
        } catch (e) {
          return void alert({ title: "Cannot open this folder as a repository", body: `${path}\n\n${api.errorText(e)}` });
        }
        const repo = { id: found.repo.id, name: found.repo.name, path: found.repo.worktrees[0]?.path ?? found.worktree };
        rememberRepo(repo.path);
        // this board's repo group, else its plain group that could become one, else another board's repo group
        const boards = latest.current;
        const hit = boards && findRepoGroup(boards, repo.path, boardName.current);
        const plain = nodesNow.current.filter(isGroupNode).find((g) => convertible(g.data.group, g.data.cards) === repo.path);
        if (plain && hit?.board !== boardName.current) {
          showGroup(plain.id, true);
          return;
        }
        if (hit) {
          if (hit.board !== boardName.current) {
            switchRef.current(hit.board);
            toast.note(`${repo.name} is already open on "${hit.board}", so Espalier switched to that board.`);
          }
          showGroup(hit.groupId);
          return;
        }
        const id = newId();
        const right = Math.max(0, ...nodesNow.current.filter((n) => !n.parentId && !n.hidden).map((n) => n.position.x + (n.width ?? 0) + GRID));
        const group = toGroupNode({
          id, title: "", color: null, collapsed: false, x: right, y: 0, free: true, repo,
          seenWorktrees: found.repo.worktrees.map((w) => w.path),
        });
        const cards = repoGroupCards(repo, id, groupSize()).map((c) => toNode({ ...c, id: newId() }));
        history.current.push(boardName.current, { removed: false, ids: [id], taken: [] });
        if (!nodesNow.current.some(isCardNode)) nameAfter.current(repo.name);
        setNodes((list) => applyGroups([group, ...list, ...cards], id));
        showGroup(id);
      },
      pickWorktree: (from, worktree) => {
        const list = nodesNow.current;
        const g = groupNode(list, list.find((n) => n.id === from)?.parentId);
        const spot = spotOf(list, g?.id);
        if (!g?.data.group.repo || !spot) return false;
        markSeen(worktree);
        setSpot(spot.id, worktree);
        return true;
      },
      markSeen,
      focusWorktree: (worktree) => {
        const v = trackerNow().find((x) => x.path === worktree && x.boards.length);
        if (!v) {
          const card = nodesNow.current.find((n) => isCardNode(n) && n.data.card.kind === "changes" && n.data.card.worktree === worktree);
          return card ? pulse(card.id) : undefined;
        }
        const [board, group] = pickBoard(v.boards, boardName.current);
        if (board !== boardName.current) switchRef.current(board);
        // being shown does not count as seen
        setNodes((list) => {
          const spot = spotOf(list, group);
          return spot ? list.map((n) => (n === spot ? { ...spot, data: { card: { ...spot.data.card, worktree, seen: undefined } } } : n)) : list;
        });
        showGroup(group);
      },
      pinSpot: (id) => {
        const list = nodesNow.current;
        const spot = list.find((n): n is CardNode => n.id === id && isCardNode(n));
        if (!spot) return;
        const { repoId, repoName, repoPath } = spot.data.card;
        const worktree = spotWorktree(trackerNow(), repoPath, spot.data.card.worktree);
        // a worktree that already has its own card is shown there instead of getting a second one
        const own = list.find((n) => isCardNode(n) && n.id !== id && n.data.card.kind === "changes" && n.data.card.worktree === worktree);
        if (own) return pulse(own.id);
        add({ kind: "changes", repoId, repoName, repoPath, worktree }, spot.parentId);
        setSpot(id, undefined);
      },
      resetLayout: (id) =>
        setNodes((list) => {
          const g = groupNode(list, id);
          return g?.data.group.repo ? applyGroups(fit(fillSlots(list, g), id, groupSize()), id) : list;
        }),
      resizeRepoGroup: (id, size) => setNodes((list) => applyGroups(fit(list, id, size), id)),
      convertGroup: async (id) => {
        const g0 = groupNode(nodesNow.current, id);
        const path = g0 && convertible(g0.data.group, g0.data.cards);
        if (!path) return;
        let found: Awaited<ReturnType<typeof api.resolveFolder>>;
        try {
          found = await api.resolveFolder(path);
        } catch (e) {
          return void toast.fail("Could not make a repo group", "Check the repository folder still exists", api.errorText(e));
        }
        const repo = { id: found.repo.id, name: found.repo.name, path: found.repo.worktrees[0]?.path ?? path };
        history.current.push(boardName.current, { swap: nodesNow.current });
        setNodes((list) => {
          const g = groupNode(list, id);
          if (!g) return list;
          let next = list.map((n) => (n === g
            ? { ...g, data: { ...g.data, group: { ...g.data.group, repo, free: true, seenWorktrees: found.repo.worktrees.map((w) => w.path) } } }
            : n));
          // the first card of each slot stays (a Changes card becomes the spot); the rest leave the group where they are
          const used = new Set<Slot>();
          for (const n of list) {
            if (n.parentId !== id || !isCardNode(n)) continue;
            const slot = slotOf(n.data.card);
            if (slot && !used.has(slot)) {
              used.add(slot);
              if (slot === "changes") next = next.map((x) => (x.id === n.id && isCardNode(x) ? { ...x, data: { card: { ...x.data.card, spot: true } } } : x));
            } else next = leaveGroup(next, n.id, absolute(n, list));
          }
          return applyGroups(fit(fillSlots(next, groupNode(next, id)!), id, groupSize()), id);
        });
        rememberRepo(repo.path);
        showGroup(id);
      },
      setMissing: (id, missing) =>
        setNodes((list) => {
          const g = groupNode(list, id);
          return !g || Boolean(g.data.missing) === missing ? list : applyGroups(list.map((n) => (n === g ? { ...g, data: { ...g.data, missing } } : n)));
        }),
    };
  }, [place, setNodes, theme, flow, groupKey, takeAway]);

  // dragging a card: highlight the group under the pointer
  const over = useRef<string | undefined>(undefined);
  const setOver = (id: string | undefined) => {
    if (over.current === id) return;
    over.current = id;
    setNodes((list) => list.map((n) => (isGroupNode(n) && Boolean(n.data.over) !== (n.id === id) ? { ...n, data: { ...n.data, over: n.id === id } } : n)));
  };

  const onNodeDrag = (e: MouseEvent | TouchEvent, node: BoardNode) => {
    if (!isCardNode(node)) return;
    const c = clientPoint(e);
    const p = flow.screenToFlowPosition({ x: c.clientX, y: c.clientY });
    const list = nodesNow.current;
    const own = list.find((n): n is GroupNode => n.id === node.parentId && isGroupNode(n));
    if (own && inBox(own, p)) return setOver(undefined);
    setOver(groupAt(list, p, node.parentId)?.id);
    if (!node.parentId) setLines(snap(node, list)?.lines ?? []);
  };

  /** Alignment with other loose cards and groups for a loose card at its current place. */
  const snap = (node: CardNode, list: BoardNode[]) => {
    if (list.filter((n) => n.selected).length > 1) return null;
    const box = (n: BoardNode): Rect => ({ x: n.position.x, y: n.position.y, w: n.width ?? 0, h: n.height ?? 0 });
    const current = list.find((n) => n.id === node.id) ?? node;
    return guides(box(current), list.filter((n) => !n.parentId && n.id !== node.id && !n.hidden).map(box));
  };

  const onNodeDragStop = (e: MouseEvent | TouchEvent, node: BoardNode, dragged: BoardNode[]) => {
    // a group dropped onto others pushes them aside
    if (!isCardNode(node)) return setNodes((list) => applyGroups(list, node.id));
    const c = clientPoint(e);
    const p = flow.screenToFlowPosition({ x: c.clientX, y: c.clientY });
    setOver(undefined);
    setLines([]);
    setNodes((list) => {
      const own = list.find((n): n is GroupNode => n.id === node.parentId && isGroupNode(n));
      const current = list.find((n) => n.id === node.id)!;
      // inside its own group the card stays where it was dropped and pushes the others aside
      if (own && inBox(own, p)) return applyGroups(nestle(list, node.id), node.id);
      const target = groupAt(list, p, node.parentId);
      if (target) {
        // every selected card dragged along goes into the group too
        let next = list;
        for (const d of list) {
          if (!isCardNode(d) || d.parentId === target.id || (d !== current && !dragged.some((n) => n.id === d.id))) continue;
          const at = absolute(d, list);
          next = joinGroup(next, d.id, target.id, { x: at.x - target.position.x, y: at.y - target.position.y });
        }
        return applyGroups(nestle(next, node.id), node.id);
      }
      if (own) return applyGroups(leaveGroup(list, node.id, absolute(current, list)), node.id);
      // a loose card lands aligned with a nearby card's edge or centre, and pushes aside what it covers
      const g = snap(node, list);
      const aligned = !g || (g.x === null && g.y === null)
        ? list
        : list.map((n) => (n.id === node.id ? { ...n, position: { x: g.x ?? n.position.x, y: g.y ?? n.position.y } } : n));
      return applyGroups(nestle(aligned, node.id), node.id);
    });
  };

  // saved boards that could not be read are never overwritten
  const savingOff = useRef(false);
  const refuseSaving = (why: string) => {
    savingOff.current = true;
    setSaved(EMPTY);
    void alert({ title: "Boards could not be read", body: `Changes will not be saved this time.\n\n${why}` });
  };

  // load saved boards once, then keep the current one in sync with the canvas
  useEffect(() => {
    api.loadBoards().then(
      (raw) => {
        const boards = readBoards(raw);
        if (!boards) return refuseSaving("The saved boards file has a shape this version does not know.");
        setSaved(boards);
        setPointing([]);
        setNodes(loadBoard(boards.boards.find((b) => b.name === boards.current)!));
        showSoon(boards.current);
      },
      (e) => refuseSaving(api.errorText(e)),
    );
  }, [setNodes]);

  const latest = useRef<SavedBoards | null>(null);
  // one save at a time, always of the newest boards, so an older save never lands last
  const save = useMemo(() => coalesce(async () => {
    if (latest.current && !savingOff.current) await api.saveBoards(latest.current);
  }), []);
  useEffect(() => {
    if (!saved) return;
    const cards = nodes.filter(isCardNode).map(toCard);
    const groups = nodes.filter(isGroupNode).map(toGroup);
    const next = { ...saved, boards: saved.boards.map((b) => (b.name === saved.current ? { ...b, cards, groups } : b)) };
    latest.current = next;
    const timer = setTimeout(save, 500);
    return () => clearTimeout(timer);
  }, [nodes, saved]);

  const switchTo = (name: string) => {
    const current = latest.current ?? saved!;
    setSaved({ ...current, current: name });
    setPointing([]);
        setNodes(loadBoard(current.boards.find((b) => b.name === name)!));
    showSoon(name);
  };
  switchRef.current = switchTo;

  const newBoard = () => {
    const current = latest.current ?? saved!;
    const name = freeName(current);
    setSaved({ current: name, boards: [...current.boards, { name, cards: [], groups: [] }] });
    setNodes([]);
  };

  const renameBoard = async () => {
    const was = (latest.current ?? saved!).current;
    const taken = (latest.current ?? saved!).boards.map((b) => b.name).filter((n) => n !== was);
    const name = await askName({ title: "Rename board", label: "Board name", initial: was, confirmLabel: "Rename", check: (n) => boardNameError(n, taken) });
    if (!name || name === was) return;
    const current = latest.current ?? saved!;
    setSaved({ current: name, boards: current.boards.map((b) => (b.name === was ? { ...b, name } : b)) });
  };

  const deleteBoard = async () => {
    const current = latest.current ?? saved!;
    if (!(await confirm({ title: `Delete the board "${current.current}"?`, body: "Its card layout is deleted. Your repositories are not touched.", confirmLabel: "Delete board", danger: true }))) return;
    const rest = current.boards.filter((b) => b.name !== current.current);
    const boards = rest.length ? rest : EMPTY.boards;
    setSaved({ current: boards[0].name, boards });
    setPointing([]);
        setNodes(loadBoard(boards[0]));
  };

  // the Rust side's worktree states and settings (it keeps the idle time since v3)
  useEffect(() => {
    startTracker();
    void loadPrefs();
  }, []);

  // the tray, a notification and a second launch (`espalier <folder>`) send events; ones sent while the window was
  // being rebuilt wait in Rust until the page asks for them
  const [focusAsked, setFocusAsked] = useState(0);
  const early = useRef<[string, unknown][]>([]);
  const handler = useRef<(name: string, payload: unknown) => void>(() => {});
  handler.current = (name, payload) => {
      if (!saved) early.current.push([name, payload]);
      else if (name === "open-folder") void actions.openRepoGroup(String(payload));
      else if (name === "focus-worktree") {
        pendingFocus.request(String(payload));
        setFocusAsked((n) => n + 1);
      } else if (name === "open-palette") setPanel("repos");
  };
  useEffect(() => {
    if (saved) early.current.splice(0).forEach(([name, payload]) => handler.current(name, payload));
  }, [saved === null]);
  useEffect(() => {
    const handle = (name: string, payload: unknown) => handler.current(name, payload);
    api.takeOpenRequest().then((path) => void (path && handle("open-folder", path)));
    api.takePendingEvents().then((events) => events.forEach(([name, payload]) => handle(name, payload)), () => {});
    const stops = ["open-folder", "focus-worktree", "open-palette"].map((name) => listen(name, (e) => handle(name, e.payload)));
    // a folder dropped on the window opens its repo group
    stops.push(getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type === "drop") e.payload.paths.forEach((p) => handle("open-folder", p));
    }));
    return () => stops.forEach((stop) => void stop.then((f) => f()));
  }, []);

  // a worktree asked for before the board and the tracker were loaded is shown once they are
  const trackerReady = useTrackerReady();
  useEffect(() => {
    const path = pendingFocus.takeWhenReady(saved !== null && trackerReady);
    if (path) actions.focusWorktree(path);
  }, [focusAsked, saved === null, trackerReady]);

  // closing saves the last edits first; the first close to the tray (`payload`) also says where the app went
  useEffect(() => {
    let hiding = false;
    const stop = listen<boolean>("close-requested", async ({ payload }) => {
      if (hiding) return;
      hiding = true;
      const saving = save();
      if (payload) {
        toast.note("Espalier is still running in the tray. Quit from the tray menu.");
        await new Promise((done) => setTimeout(done, 2500));
      }
      await saving;
      await api.hideWindow().catch(() => {});
      hiding = false;
    });
    return () => void stop.then((f) => f());
  }, []);

  // loose cards and whole groups are lined up; cards inside a group keep their group's layout
  const tidyUp = () => {
    const width = window.innerWidth;
    setNodes((list) => {
      const boxes = list.filter((n) => !n.parentId).map((n) =>
        isCardNode(n) ? toCard(n) : { id: n.id, x: n.position.x, y: n.position.y, w: n.width ?? 0, h: n.height ?? 0 },
      );
      const at = new Map(tidy(boxes, width).map((b) => [b.id, { x: b.x, y: b.y }]));
      return applyGroups(list.map((n) => (at.has(n.id) ? { ...n, position: at.get(n.id)! } : n)));
    });
    flow.setViewport({ x: GRID, y: GRID, zoom: 1 });
  };

  const groupAll = () =>
    setNodes((list) => {
      const { cards, groups } = groupByRepo(list.filter(isCardNode).map(toCard), list.filter(isGroupNode).map(toGroup));
      return applyGroups([...groups.map(toGroupNode), ...cards.map(toNode)]);
    });

  useBackground(nodes.filter(isCardNode).map((n) => n.data.card.repoPath).filter(Boolean));

  // ctrl+k palette, ctrl+shift+f search, ? shortcuts; not while typing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // keys typed into a terminal belong to the shell
      if (t instanceof Element && t.closest(".xterm")) return;
      const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      // ctrl+z / ctrl+y (or ctrl+shift+z) bring back or close cards again; typing keeps its own undo
      if (ctrl && !typing && (key === "z" || key === "y")) {
        e.preventDefault();
        return step(key === "y" || e.shiftKey);
      }
      let next: typeof panel = null;
      if (ctrl && !e.shiftKey && e.key.toLowerCase() === "k") (next = "palette"), markTip("palette");
      else if (ctrl && e.shiftKey && e.key.toLowerCase() === "f") next = "search";
      else if (!ctrl && !typing && e.key === "?") {
        e.preventDefault();
        return setHelp((open) => !open);
      }
      if (!next) return;
      e.preventDefault();
      setPanel(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const selected = nodes.filter((n): n is CardNode => isCardNode(n) && Boolean(n.selected));

  /** Puts the selected cards into a new group where the first of them was. */
  const groupSelected = () =>
    setNodes((list) => {
      const picked = list.filter((n): n is CardNode => isCardNode(n) && Boolean(n.selected))
        .map((n) => ({ n, at: absolute(n, list) }))
        .sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x);
      if (!picked.length) return list;
      const made = toGroupNode({ id: newId(), title: "", color: null, collapsed: false, x: picked[0].at.x, y: picked[0].at.y });
      let next: BoardNode[] = [made, ...list.map((n) => (n.selected ? { ...n, selected: false } : n))];
      picked.forEach(({ n }, i) => {
        next = joinGroup(next, n.id, made.id);
        next = next.map((x) => (x.id === n.id && isCardNode(x) ? { ...x, data: { card: { ...x.data.card, order: i } } } : x));
      });
      return applyGroups(next);
    });

  const closeSelected = () => actions.closeCards(selected.map((n) => n.id));

  /** Asks for a repository folder and opens its repo group. */
  const browseRepo = () => pickFolder({ directory: true }).then((picked) => void (typeof picked === "string" && actions.openRepoGroup(picked)));

  // the "?" popover, and the one-time tip due now (Ctrl+K once the board has something on it, then the worktree tip)
  const [help, setHelp] = useState(false);
  const tips = usePrefs()?.tips_seen;
  const hasRepoGroup = nodes.some((n) => isGroupNode(n) && Boolean(n.data.group.repo));
  const tip = tips ? nextTip(tips, { firstLaunch: nodes.length > 0, hasRepoGroup }) : null;

  const paletteItems = (): PaletteItem[] => {
    const cards = nodes.filter(isCardNode).map((n) => n.data.card);
    const changes = cards.filter((c) => c.kind === "changes" && c.worktree);
    const run = (what: "Fetch" | "Pull", job: Promise<string>, branch?: string) =>
      job.then(
        (out) => toast.ok(summarize(what === "Fetch" ? "fetch" : "pull", out.trim(), branch), out.trim() || undefined),
        (e) => toast.fail(`${what} failed`, nextStep(e), api.errorText(e)),
      );
    return [
      ...recentRepos().map((path): PaletteItem => ({
        id: `repo:${path}`, group: "Repos", label: `Open repo ${baseName(path)}`, detail: path, icon: "ci-repo", run: () => void actions.openRepoGroup(path),
      })),
      { id: "open-repo", group: "Repos", label: "Open repo…", detail: "Choose a folder", icon: "ci-folder-opened", run: () => void browseRepo() },
      ...cards.map((c): PaletteItem => ({
        id: `card:${c.id}`, group: "Cards", label: cardLabel(c), icon: KIND_ICON[c.kind], run: () => actions.pulse(c.id),
      })),
      ...changes.flatMap((c): PaletteItem[] => [
        { id: `fetch:${c.id}`, group: "Worktrees", label: `Fetch ${cardLabel(c)}`, git: true, icon: "ci-cloud-download", run: () => void run("Fetch", api.fetchRemotes(c.worktree!)) },
        { id: `pull:${c.id}`, group: "Worktrees", label: `Pull ${cardLabel(c)}`, git: true, icon: "ci-arrow-down", run: () => void run("Pull", api.pull(c.worktree!), c.branch) },
      ]),
      { id: "add", group: "Commands", label: "Add card", icon: "ci-add", run: () => setAdding({}) },
      { id: "add-group", group: "Commands", label: "Add group", icon: "ci-layers", run: actions.addGroup },
      { id: "fit", group: "Commands", label: "Fit all cards", icon: "ci-screen-full", run: () => pane.current && fitAll(flow, pane.current) },
      { id: "tidy", group: "Commands", label: "Tidy cards", icon: "ci-layers", run: tidyUp },
      { id: "group-repo", group: "Commands", label: "Group by repo", icon: "ci-repo", run: groupAll },
      { id: "search", group: "Commands", label: "Search changes", icon: "ci-search", run: () => setPanel("search") },
      { id: "theme", group: "Commands", label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme", icon: "ci-color-mode", run: () => setTheme(theme === "dark" ? "light" : "dark") },
      { id: "settings", group: "Commands", label: "Settings", icon: "ci-settings-gear", run: () => setSettings(true) },
      { id: "keys", group: "Commands", label: "Keyboard shortcuts", icon: "ci-info", run: () => setPanel("keys") },
      { id: "new-board", group: "Commands", label: "New board", icon: "ci-add", run: newBoard },
      ...(saved?.boards ?? []).filter((b) => b.name !== saved?.current).map((b): PaletteItem => ({
        id: `board:${b.name}`, group: "Boards", label: b.name, icon: "ci-multiple-windows", run: () => switchTo(b.name),
      })),
    ];
  };

  const searchPlaces = () => {
    const cards = nodes.filter(isCardNode).map((n) => n.data.card);
    return {
      worktrees: cards.filter((c) => c.kind === "changes" && c.worktree).map((c) => ({ path: c.worktree!, label: cardLabel(c), from: c.id })),
      repos: cards.filter((c) => c.kind === "worktrees").map((c) => ({ path: c.repoPath, from: c.id })),
    };
  };

  return (
    <BoardContext.Provider value={actions}>
      <FloatHost>
      <TopBar
        saved={saved}
        cards={nodes.filter(isCardNode).map((n) => n.data.card)}
        onJump={actions.pulse}
        onFocus={actions.focusWorktree}
        onSwitch={switchTo}
        onNewBoard={newBoard}
        onRenameBoard={() => void renameBoard()}
        onDeleteBoard={() => void deleteBoard()}
        onOpenRepo={() => setPanel("repos")}
        onAddCard={() => setAdding({})}
        onPalette={() => (markTip("palette"), setPanel("palette"))}
        help={help}
        setHelp={setHelp}
        onAllKeys={() => setPanel("keys")}
        paletteTip={tip === "palette"}
        theme={choice}
        setTheme={setTheme}
        onSettings={() => setSettings(true)}
      />
      <div className="canvas" ref={pane}>
        <ReactFlow
          nodes={nodes}
          onNodesChange={onNodesChange}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          nodeTypes={nodeTypes}
          forceColorMode={theme}
          snapToGrid
          snapGrid={[GRID, GRID]}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          panOnScroll
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          deleteKeyCode={null}
          selectionKeyCode="Shift"
          multiSelectionKeyCode="Shift"
          defaultViewport={{ x: GRID, y: GRID, zoom: 1 }}
          onMoveEnd={(_, v) => localStorage.setItem(VIEW_KEY + boardName.current, JSON.stringify(v))}
        >
          <Grid />
          <ZoomBar
            pane={pane}
            arrange={[
              { kind: "item", label: "Tidy cards", icon: LayoutGrid, run: tidyUp },
              { kind: "item", label: "Group by repo", icon: BookMarked, run: groupAll },
            ]}
          />
          <OffscreenArrows ids={pointing} pane={pane} onSeen={unpoint} />
          {lines.length > 0 && (
            <ViewportPortal>
              <svg className="guides" aria-hidden="true">
                {lines.map((l, i) => <line key={i} {...l} />)}
              </svg>
            </ViewportPortal>
          )}
        </ReactFlow>
        {selected.length > 1 && (
          <div className="seltool" role="toolbar" aria-label="Selected cards">
            <span>{selected.length} cards selected</span>
            <button type="button" className="btn" onClick={groupSelected}>
              <Icon name="ci-layers" />
              Group
            </button>
            <button type="button" className="btn" onClick={closeSelected}>
              <Icon name="ci-close" />
              Close
            </button>
          </div>
        )}
        {nodes.length === 0 && saved && (
          <Welcome recent={recentRepos()} onOpen={(path) => void actions.openRepoGroup(path)} onBrowse={() => void browseRepo()} />
        )}
      </div>
      {adding && <AddCardDialog group={adding.group} kind={adding.kind} onClose={() => setAdding(null)} />}
      {asking && (
        <Dialog
          open
          size="sm"
          title={asking.length > 1 ? `Close these ${asking.length} cards?` : "Close this card?"}
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button onClick={() => setAsking(null)}>Cancel</Button>
              <Button
                variant="primary"
                autoFocus
                onClick={() => {
                  if (noMore) changePrefs({ confirmClose: false });
                  takeAway(asking);
                  setAsking(null);
                }}
              >
                Close
              </Button>
            </>
          }
        >
          <p className="k-dialog-text">Your files are not touched, and Ctrl+Z brings {asking.length > 1 ? "them" : "it"} back.</p>
          <label className="check"><input type="checkbox" checked={noMore} onChange={(e) => setNoMore(e.target.checked)} /> Don't ask again</label>
        </Dialog>
      )}
      {settings && <SettingsDialog theme={choice} setTheme={setTheme} onClose={() => setSettings(false)} />}
      {(panel === "palette" || panel === "repos") && (
        <Palette items={paletteItems()} initial={panel === "repos" ? "Open repo" : ""} onClose={() => setPanel(null)} />
      )}
      {panel === "search" && <SearchChanges {...searchPlaces()} onClose={() => setPanel(null)} />}
      {panel === "keys" && <Shortcuts onClose={() => setPanel(null)} />}
      </FloatHost>
    </BoardContext.Provider>
  );
}

/** The board in the given theme. */
export function Board({ theme, choice, setTheme }: { theme: "dark" | "light"; choice: Theme; setTheme: (t: Theme) => void }) {
  return (
    <ReactFlowProvider>
      <Canvas theme={theme} choice={choice} setTheme={setTheme} />
    </ReactFlowProvider>
  );
}
