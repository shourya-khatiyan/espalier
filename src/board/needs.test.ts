import { describe, expect, it } from "vitest";
import { cardNeeds, needItems, needYou, statePill, type Needs } from "./needs";
import type { Card, WtView } from "../types";

describe("card needs", () => {
  it("cardNeeds prefers done over changes and ignores PR and graph cards", () => {
    expect(cardNeeds("changes", { changed: 3, idle: true })).toBe("done");
    expect(cardNeeds("changes", { changed: 3, idle: false })).toBe("changes");
    expect(cardNeeds("changes", { changed: 0, idle: false })).toBeNull();
    expect(cardNeeds("worktrees", { changed: 1, idle: false })).toBe("changes");
    expect(cardNeeds("pr", { changed: 5, idle: true })).toBeNull();
    expect(cardNeeds("graph", { changed: 5, idle: true })).toBeNull();
    expect(cardNeeds("diff", { changed: 5, idle: true })).toBeNull();
  });

  it("statePill shows conflicts first, then a finished agent, then changed files", () => {
    expect(statePill({ changed: 3, idle: false, conflicts: 0 })).toEqual({ tone: "changes", text: "3 changed" });
    expect(statePill({ changed: 3, idle: true, conflicts: 0 })).toEqual({ tone: "done", text: "Done?" });
    expect(statePill({ changed: 0, idle: false, conflicts: 2 })).toEqual({ tone: "conflict", text: "2 conflicts" });
    expect(statePill({ changed: 5, idle: true, conflicts: 1 })).toEqual({ tone: "conflict", text: "1 conflict" });
    expect(statePill({ changed: 0, idle: false, conflicts: 0 })).toEqual({ tone: null, text: "" });
  });

  it("needYou lists worktree cards that look done or have conflicts, conflicts first", () => {
    const c = (id: string, kind: Card["kind"] = "changes"): Card => ({ id, kind, repoId: "r", repoName: "r", repoPath: "/r", worktree: `/w${id}`, x: 0, y: 0, w: 1, h: 1 });
    const needs = new Map<string, Needs>([["1", "done"], ["2", "changes"], ["3", "conflict"], ["4", "done"]]);
    expect(needYou([c("1"), c("2"), c("3"), c("4", "worktrees")], needs).map((x) => x.id)).toEqual(["3", "1"]);
    expect(needYou([c("2")], needs)).toEqual([]);
  });
});

describe("need-you strip", () => {
  const v = (path: string, state: WtView["state"], branch: string | null = null): WtView =>
    ({ path, repo_path: "F:/ai", repo_name: "ai", branch, state, changed: 2, boards: [] });
  const c = (id: string, worktree: string): Card =>
    ({ id, kind: "changes", repoId: "r", repoName: "ai", repoPath: "F:/ai", worktree, x: 0, y: 0, w: 1, h: 1 });

  it("lists tracked worktrees that are done or new, plus loose cards the tracker does not already show", () => {
    const views = [v("F:/a", "done", "demo/a"), v("F:/b", "new"), v("F:/c", "working"), v("F:/a", "done", "demo/a")];
    const cards = [c("1", "F:/a"), c("2", "F:/x"), c("3", "F:/y")];
    const needs = new Map<string, Needs>([["1", "done"], ["2", "conflict"], ["3", "changes"]]);
    const got = needItems(views, cards, needs);
    expect(got.map((i) => [i.key, i.tone])).toEqual([["card:2", "conflict"], ["F:/a", "done"], ["F:/b", "new"]]);
    expect(got[1].label).toBe("demo/a");
    expect(got[2].label).toBe("b");
    expect(got[0].cardId).toBe("2");
    expect(got[1].worktree).toBe("F:/a");
  });
});
