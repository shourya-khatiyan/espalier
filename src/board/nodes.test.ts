import { describe, expect, it } from "vitest";
import type { Card, Group } from "../types";
import { applyGroups, toGroupNode, toNode, type BoardNode } from "./nodes";

const card = (id: string, x: number, y: number, w: number, h: number, groupId?: string): Card =>
  ({ id, kind: "changes", repoId: "r", repoName: "r", repoPath: "/r", x, y, w, h, groupId });
const group = (id: string, x: number, y: number, free = true): Group => ({ id, title: "", color: null, collapsed: false, x, y, free });
const pos = (list: BoardNode[], id: string) => list.find((n) => n.id === id)!.position;
const size = (list: BoardNode[], id: string) => { const n = list.find((n) => n.id === id)!; return [n.width, n.height]; };

describe("applyGroups", () => {
  it("lets a card sit beside a tall card, under a short one", () => {
    const list = applyGroups([
      toGroupNode(group("g", 0, 0)),
      toNode(card("tall", 16, 52, 300, 600, "g")),
      toNode(card("short", 332, 52, 300, 200, "g")),
      toNode(card("new", 332, 268, 300, 300, "g")),
    ], "new");
    expect(pos(list, "new")).toEqual({ x: 332, y: 268 });
    expect(pos(list, "tall")).toEqual({ x: 16, y: 52 });
    expect(size(list, "g")).toEqual([648, 668]);
  });

  it("gives an old group its row layout once, then keeps places", () => {
    const old = applyGroups([toGroupNode(group("g", 0, 0, false)), toNode({ ...card("a", 999, 999, 300, 200, "g"), order: 0 }), toNode({ ...card("b", 0, 0, 300, 200, "g"), order: 1 })]);
    expect(pos(old, "a")).toEqual({ x: 16, y: 52 });
    const g = old.find((n) => n.id === "g")!;
    expect(g.type === "group" && g.data.group.free).toBe(true);
  });

  it("pushes the group below when a group grows into it, and only what it hits", () => {
    const list = applyGroups([
      toGroupNode(group("top", 0, 0)),
      toGroupNode(group("below", 0, 300)),
      toGroupNode(group("aside", 2000, 0)),
      toNode(card("a", 16, 52, 300, 500, "top")),
      toNode(card("b", 16, 52, 300, 200, "below")),
      toNode(card("c", 16, 52, 300, 200, "aside")),
    ], "a");
    // top is now 16 + 500 + 16 + 52 = 568 tall: below moves to 568 + 16
    expect(pos(list, "below")).toEqual({ x: 0, y: 584 });
    expect(pos(list, "top")).toEqual({ x: 0, y: 0 });
    expect(pos(list, "aside")).toEqual({ x: 2000, y: 0 });
  });

  it("pushes aside cards a dropped card covers, keeping the dropped one where it is", () => {
    const list = applyGroups([
      toGroupNode(group("g", 0, 0)),
      toNode(card("a", 16, 52, 300, 200, "g")),
      toNode(card("drop", 100, 60, 300, 200, "g")),
    ], "drop");
    expect(pos(list, "drop")).toEqual({ x: 100, y: 60 });
    const a = pos(list, "a");
    expect(a.x >= 416 || a.y >= 276).toBe(true);
  });

  it("keeps the canvas from taking mouse presses on a repo group's locked cards, so their menus open", () => {
    const top = group("g", 0, 0);
    const list = applyGroups([toGroupNode({ ...top, repo: { id: "r", name: "r", path: "C:/r" } }), toNode(card("a", 16, 52, 300, 200, "g"))]);
    const locked = list.find((n) => n.id === "a")!;
    expect(locked.draggable).toBe(false);
    expect(locked.className?.split(" ")).toContain("nopan");
  });
});
