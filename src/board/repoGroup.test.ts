import { describe, expect, it } from "vitest";
import type { Card, Group, SavedBoards, WtView } from "../types";
import { readBoards } from "./boardStore";
import { convertible, findRepoGroup, pickBoard, layoutRepoGroup, repoGroupSize, SLOT_MIN, slotOf, spotWorktree, type Slot } from "./repoGroup";
import type { Rect } from "./guides";

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const card = (kind: Card["kind"], extra: Partial<Card> = {}): Card =>
  ({ id: kind, kind, repoId: "r", repoName: "ai", repoPath: "F:/ai", x: 0, y: 0, w: 1, h: 1, ...extra });
const group = (extra: Partial<Group> = {}): Group => ({ id: "g", title: "", color: null, collapsed: false, x: 0, y: 0, ...extra });
const view = (path: string, state: WtView["state"]): WtView =>
  ({ path, repo_path: "F:/ai", repo_name: "ai", branch: null, state, changed: 0, boards: [] });

describe("repo group layout", () => {
  it("puts worktrees, changes and pull requests in a row with the terminal across the bottom", () => {
    const s = layoutRepoGroup({ w: 1400, h: 900 });
    expect(s.worktrees.x).toBeLessThan(s.changes.x);
    expect(s.changes.x).toBeLessThan(s.pr.x);
    expect(s.terminal.y).toBeGreaterThan(s.worktrees.y + s.worktrees.h);
    expect(s.terminal.w).toBe(s.pr.x + s.pr.w - s.worktrees.x);
    const slots = Object.values(s);
    slots.forEach((a, i) => slots.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
  });

  it("starts at 1400 × 900, or smaller to fit a smaller canvas at 100%", () => {
    expect(repoGroupSize()).toEqual({ w: 1400, h: 900 });
    expect(repoGroupSize({ width: 2560, height: 1300 })).toEqual({ w: 1400, h: 900 });
    expect(repoGroupSize({ width: 1400, height: 850 })).toEqual({ w: 1316, h: 799 });
  });

  it("never makes a slot smaller than its minimum", () => {
    const s = layoutRepoGroup({ w: 400, h: 300 });
    for (const slot of Object.keys(SLOT_MIN) as Slot[]) {
      expect(s[slot].w).toBeGreaterThanOrEqual(SLOT_MIN[slot].w);
      expect(s[slot].h).toBeGreaterThanOrEqual(SLOT_MIN[slot].h);
    }
  });

  it("knows which slot a card fills", () => {
    expect(slotOf(card("worktrees"))).toBe("worktrees");
    expect(slotOf(card("changes", { spot: true }))).toBe("changes");
    expect(slotOf(card("terminal"))).toBe("terminal");
    expect(slotOf(card("graph"))).toBeNull();
    expect(slotOf(card("diff"))).toBeNull();
  });
});

describe("finding and converting repo groups", () => {
  const boards: SavedBoards = {
    current: "A",
    boards: [
      { name: "B", cards: [], groups: [group({ id: "gb", repo: { id: "r", name: "ai", path: "F:/ai" } })] },
      { name: "A", cards: [], groups: [group({ id: "ga", repo: { id: "r", name: "ai", path: "F:/ai" } })] },
    ],
  };

  it("jumps to the repo group on the current board first", () => {
    expect(findRepoGroup(boards, "F:/ai", "A")).toEqual({ board: "A", groupId: "ga" });
    expect(findRepoGroup(boards, "F:/ai", "C")).toEqual({ board: "B", groupId: "gb" });
    expect(findRepoGroup(boards, "F:/other", "A")).toBeNull();
  });

  it("offers to convert a plain group that holds a Worktrees card", () => {
    expect(convertible(group(), [card("worktrees", { groupId: "g" }), card("pr", { groupId: "g" })])).toBe("F:/ai");
    expect(convertible(group(), [card("pr", { groupId: "g" })])).toBeNull();
    expect(convertible(group({ repo: { id: "r", name: "ai", path: "F:/ai" } }), [card("worktrees", { groupId: "g" })])).toBeNull();
  });
});

describe("the Changes spot", () => {
  const views = [view("F:/ai", "quiet"), view("F:/ai-a", "changes"), view("F:/ai-b", "done"), view("F:/ai-c", "new")];

  it("shows the picked worktree, then one that looks done, then the main folder", () => {
    expect(spotWorktree(views, "F:/ai", "F:/ai-a")).toBe("F:/ai-a");
    expect(spotWorktree(views, "F:/ai")).toBe("F:/ai-b");
    expect(spotWorktree([view("F:/ai", "quiet"), view("F:/ai-c", "new")], "F:/ai")).toBe("F:/ai-c");
    expect(spotWorktree([view("F:/ai", "quiet")], "F:/ai")).toBe("F:/ai");
  });

  it("drops a picked worktree that is gone", () => {
    expect(spotWorktree(views, "F:/ai", "F:/deleted")).toBe("F:/ai-b");
  });
});

describe("old boards", () => {
  it("load their plain groups unchanged", () => {
    const g = group({ title: "mine", free: true });
    const got = readBoards({ current: "B", boards: [{ name: "B", cards: [card("pr", { groupId: "g" })], groups: [g] }] });
    expect(got?.boards[0].groups).toEqual([g]);
    expect(got?.boards[0].cards[0].groupId).toBe("g");
  });
});

describe("pickBoard", () => {
  it("prefers the current board, else the first", () => {
    const boards: [string, string][] = [["a", "1"], ["b", "2"]];
    expect(pickBoard(boards, "b")).toEqual(["b", "2"]);
    expect(pickBoard(boards, "z")).toEqual(["a", "1"]);
  });
});
