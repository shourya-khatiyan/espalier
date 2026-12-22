import { describe, expect, it } from "vitest";
import type { Card, Group } from "../types";
import { toGroupNode, toNode, type BoardNode } from "./nodes";
import { History, putBack, swapBack, takeOut } from "./history";

const card = (id: string, x: number, y: number, groupId?: string, source?: string): Card =>
  ({ id, kind: source ? "diff" : "changes", repoId: "r", repoName: "r", repoPath: "/r", x, y, w: 300, h: 200, groupId, source });
const group = (id: string, x: number, y: number): Group => ({ id, title: "", color: null, collapsed: false, x, y, free: true });
const ids = (list: BoardNode[]) => list.map((n) => n.id).sort();

describe("takeOut and putBack", () => {
  const board = () => [toGroupNode(group("g", 1000, 0)), toNode(card("a", 16, 52, "g")), toNode(card("b", 0, 0)), toNode(card("d", 400, 0, undefined, "b"))];

  it("takes a card with the diffs it opened, and puts them back where they were", () => {
    const { list, taken } = takeOut(board(), ["b"]);
    expect(ids(list)).toEqual(["a", "g"]);
    const back = putBack(list, taken);
    expect(ids(back)).toEqual(["a", "b", "d", "g"]);
    expect(back.find((n) => n.id === "b")!.position).toEqual({ x: 0, y: 0 });
  });

  it("takes a whole group with its cards as one step", () => {
    const { list, taken } = takeOut(board(), ["g"]);
    expect(ids(list)).toEqual(["b", "d"]);
    const back = putBack(list, taken);
    expect(back.find((n) => n.id === "a")!.parentId).toBe("g");
    // a group comes before its cards, as React Flow needs
    expect(back.findIndex((n) => n.id === "g")).toBeLessThan(back.findIndex((n) => n.id === "a"));
  });

  it("puts a grouped card back loose, at its old place, when its group is gone", () => {
    const { taken } = takeOut(board(), ["a"]);
    const noGroup = board().filter((n) => n.id !== "g" && n.id !== "a");
    const a = putBack(noGroup, taken).find((n) => n.id === "a")!;
    expect(a.parentId).toBeUndefined();
    expect(a.position).toEqual({ x: 1016, y: 52 });
  });
});

describe("History", () => {
  it("keeps 30 steps per board and drops redo after a new step", () => {
    const h = new History();
    for (let i = 0; i < 35; i++) h.push("one", { removed: true, ids: [`c${i}`], taken: [] });
    let n = 0;
    while (h.undo("one")) n++;
    expect(n).toBe(30);
    expect(h.undo("two")).toBeUndefined();
    h.push("one", { removed: true, ids: ["x"], taken: [] });
    expect(h.redo("one")).toBeUndefined();
  });

  it("moves a step from undo to redo and back", () => {
    const h = new History();
    const step = { removed: false, ids: ["a"], taken: [] };
    h.push("b", step);
    expect(h.undo("b")).toBe(step);
    expect(h.redo("b")).toBe(step);
    expect(h.redo("b")).toBeUndefined();
  });

  it("undoes and redoes turning a group into a repo group by trading whole boards", () => {
    const before: BoardNode[] = [toGroupNode(group("g", 0, 0))];
    const after: BoardNode[] = [toGroupNode({ ...group("g", 0, 0), repo: { id: "r", name: "r", path: "/r" } })];
    const step = { swap: before };
    expect(swapBack(step, after)).toBe(before);
    expect(swapBack(step, before)).toBe(after);
  });
});
