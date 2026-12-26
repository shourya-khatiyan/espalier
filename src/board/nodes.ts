/** Canvas nodes for cards and groups, and the step that sizes groups and keeps everything apart. */
import type { Node } from "@xyflow/react";
import type { Card, CardKind, Group } from "../types";
import { EMPTY_GROUP, GROUP_GAP, GROUP_HEADER, GROUP_PAD, layoutGroup } from "./groups";
import { settle } from "./settle";

export type CardNode = Node<{ card: Card }, "card">;
/** `missing`: a repo group whose folder is gone; its cards are hidden behind a notice (not saved). */
export type GroupNode = Node<{ group: Group; cards: Card[]; over?: boolean; missing?: boolean }, "group">;
export type BoardNode = CardNode | GroupNode;

export const SIZES: Record<CardKind, [number, number]> = {
  changes: [352, 560], diff: [720, 560], graph: [608, 560], pr: [400, 560], worktrees: [480, 384], terminal: [640, 400],
};

/** Width of a repo group whose folder is missing: room for the path and its two buttons. */
const MISSING_W = 560;

export const isCardNode = (n: BoardNode): n is CardNode => n.type === "card";
export const isGroupNode = (n: BoardNode): n is GroupNode => n.type === "group";

/** Turns saved card data into a canvas node; a grouped card gets its place from applyGroups. */
export const toNode = (card: Card): CardNode => ({
  id: card.id, type: "card", position: { x: card.x, y: card.y }, width: card.w, height: card.h,
  parentId: card.groupId, dragHandle: ".card-head, .far-face", data: { card },
});

/** Reads the card back with its current position, size and group. */
export const toCard = (node: CardNode): Card => ({
  ...node.data.card,
  groupId: node.parentId,
  order: node.parentId ? node.data.card.order : undefined,
  x: node.position.x, y: node.position.y,
  w: node.width ?? node.data.card.w, h: node.height ?? node.data.card.h,
});

/** Turns a saved group into a canvas node; its size comes from applyGroups. */
export const toGroupNode = (group: Group): GroupNode => ({
  id: group.id, type: "group", position: { x: group.x, y: group.y }, dragHandle: ".group-head",
  selectable: false, data: { group, cards: [] },
});

/** Reads the group back with its current position. */
export const toGroup = (node: GroupNode): Group => ({ ...node.data.group, x: node.position.x, y: node.position.y });

/** Sizes every group around its cards and keeps cards and groups from covering each other.
 * Cards in a group keep their own places (a group not yet `free` gets them laid out in rows once).
 * Whatever overlaps is pushed right or down; `anchor`, the card or group that just changed, stays put.
 * Groups come first in the result, as the canvas needs parents before children. */
export function applyGroups(list: BoardNode[], anchor?: string): BoardNode[] {
  const groups = list.filter(isGroupNode);
  const cards = list.filter(isCardNode);
  const size = (n: BoardNode) => ({ w: n.width ?? (isCardNode(n) ? n.data.card.w : 0), h: n.height ?? (isCardNode(n) ? n.data.card.h : 0) });
  const placed = new Map<string, CardNode>();
  const sized = groups.map((g) => {
    let kids = cards.filter((c) => c.parentId === g.id);
    if (!g.data.group.free) {
      kids = [...kids].sort((a, b) => (a.data.card.order ?? 0) - (b.data.card.order ?? 0));
      const { positions } = layoutGroup(kids.map(size));
      kids = kids.map((k, i) => ({ ...k, position: positions[i] }));
    }
    // keep cards inside the group's padding, then push apart any that overlap
    kids = kids.map((k) => ({ ...k, position: { x: Math.max(GROUP_PAD, k.position.x), y: Math.max(GROUP_HEADER + GROUP_PAD, k.position.y) } }));
    const moves = settle(kids.map((k) => ({ id: k.id, ...k.position, ...size(k) })), anchor ? [anchor] : [], GROUP_GAP);
    kids = kids.map((k) => ({ ...k, position: moves.get(k.id) ?? k.position }));
    const collapsed = g.data.group.collapsed;
    // cards of a repo group sit in fixed slots: they cannot be dragged or resized on their own;
    // React Flow marks only draggable cards "nopan", without it the canvas takes the mouse press that opens a menu
    const fixed = Boolean(g.data.group.repo);
    const hidden = collapsed || Boolean(g.data.missing);
    for (const k of kids) {
      placed.set(k.id, { ...k, className: fixed ? "in-group in-repo nopan" : "in-group", draggable: !fixed, hidden, data: { card: { ...k.data.card, groupId: g.id } } });
    }
    const w = g.data.missing ? MISSING_W : kids.length ? Math.max(...kids.map((k) => k.position.x + size(k).w)) + GROUP_PAD : EMPTY_GROUP.w;
    const h = kids.length ? Math.max(...kids.map((k) => k.position.y + size(k).h)) + GROUP_PAD : EMPTY_GROUP.h;
    const reading = [...kids].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    return {
      ...g,
      width: Math.max(w, EMPTY_GROUP.w),
      height: collapsed ? GROUP_HEADER + 2 : g.data.missing ? EMPTY_GROUP.h : Math.max(h, EMPTY_GROUP.h),
      data: { ...g.data, group: { ...g.data.group, free: true }, cards: reading.map((k) => placed.get(k.id)!.data.card) },
    };
  });
  // a card whose group is gone becomes loose where it was
  const rest = cards.map((c) =>
    placed.get(c.id) ?? (c.parentId && !groups.some((g) => g.id === c.parentId) ? { ...c, parentId: undefined, hidden: false, className: undefined } : c),
  );
  // on the board, groups and loose cards push each other the same way; a grouped anchor pushes as its group
  const top: BoardNode[] = [...sized, ...rest.filter((c) => !c.parentId)];
  const lead = anchor && cards.find((c) => c.id === anchor)?.parentId;
  const moves = settle(top.filter((n) => !n.hidden).map((n) => ({ id: n.id, ...n.position, ...size(n) })), anchor ? [lead || anchor] : [], GROUP_GAP);
  const moved = <T extends BoardNode>(n: T): T => (moves.has(n.id) ? { ...n, position: moves.get(n.id)! } : n);
  return [...sized.map(moved), ...rest.map(moved)];
}

/** The card's top-left on the board, for a card inside a group too. */
export function absolute(node: BoardNode, list: BoardNode[]): { x: number; y: number } {
  const parent = node.parentId ? list.find((n) => n.id === node.parentId) : undefined;
  return parent ? { x: parent.position.x + node.position.x, y: parent.position.y + node.position.y } : node.position;
}

/** True when `p` is inside the group's box. */
export const inBox = (g: GroupNode, p: { x: number; y: number }) =>
  p.x >= g.position.x && p.x <= g.position.x + (g.width ?? 0) && p.y >= g.position.y && p.y <= g.position.y + (g.height ?? 0);

/** The group whose box holds `point`, if any. */
export function groupAt(list: BoardNode[], point: { x: number; y: number }, except?: string): GroupNode | undefined {
  return list.filter(isGroupNode).find((g) => g.id !== except && inBox(g, point));
}
