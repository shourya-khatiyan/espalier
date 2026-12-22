import { describe, expect, it } from "vitest";
import type { Card, Group } from "../types";
import { groupByRepo, groupSummary, layoutGroup } from "./groups";

const box = (w: number, h: number) => ({ w, h });

describe("groups", () => {
  it("layoutGroup keeps order and gives a near-square box", () => {
    const { positions, w, h } = layoutGroup([box(300, 200), box(300, 200), box(300, 200), box(300, 200)]);
    // two rows of two, in order: the squarest choice
    expect(positions).toEqual([
      { x: 16, y: 52 }, { x: 332, y: 52 },
      { x: 16, y: 268 }, { x: 332, y: 268 },
    ]);
    expect([w, h]).toEqual([648, 484]);
    // one card: the box hugs it
    expect(layoutGroup([box(300, 200)])).toEqual({ positions: [{ x: 16, y: 52 }], w: 332, h: 268 });
    // no cards: just the header and padding
    expect(layoutGroup([])).toEqual({ positions: [], w: 360, h: 180 });
  });

  it("layoutGroup moves only later cards when one card grows", () => {
    const before = layoutGroup([box(300, 200), box(300, 200), box(300, 200), box(300, 200)]).positions;
    const after = layoutGroup([box(300, 200), box(300, 300), box(300, 200), box(300, 200)]).positions;
    expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
    expect(after[2].y).toBeGreaterThan(before[2].y);
  });

  it("groupByRepo makes one group per repo and leaves grouped cards", () => {
    const c = (id: string, repoId: string, x: number, y: number, groupId?: string): Card =>
      ({ id, kind: "changes", repoId, repoName: repoId, repoPath: `/${repoId}`, x, y, w: 100, h: 100, groupId });
    const kept: Group = { id: "g0", title: "mine", color: null, collapsed: false, x: 0, y: 0 };
    const { cards, groups } = groupByRepo([c("1", "a", 500, 0), c("2", "b", 0, 0), c("3", "a", 100, 0), c("4", "b", 0, 0, "g0")], [kept]);
    expect(groups).toHaveLength(3);
    expect(groups[0]).toBe(kept);
    const groupOf = (id: string) => cards.find((x) => x.id === id)!.groupId;
    expect(groupOf("4")).toBe("g0");
    expect(groupOf("1")).toBe(groupOf("3"));
    expect(groupOf("1")).not.toBe(groupOf("2"));
    // left to right order inside the new group
    expect(cards.find((x) => x.id === "3")!.order).toBeLessThan(cards.find((x) => x.id === "1")!.order!);
  });

  it("groupSummary counts worktrees and changed files", () => {
    const c = (id: string, worktree?: string): Card =>
      ({ id, kind: worktree ? "changes" : "graph", repoId: "r", repoName: "r", repoPath: "/r", worktree, x: 0, y: 0, w: 1, h: 1 });
    expect(groupSummary([c("1", "/a"), c("2", "/b"), c("3", "/a"), c("4")], { "/a": 5, "/b": 7 })).toBe("2 worktrees · 12 changed");
    expect(groupSummary([c("1", "/a")], {})).toBe("1 worktree");
    expect(groupSummary([c("1"), c("2")], {})).toBe("2 cards");
  });
});
