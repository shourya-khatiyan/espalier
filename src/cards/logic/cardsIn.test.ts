import { describe, expect, it } from "vitest";
import type { Card } from "../../types";
import { cardsIn } from "./cardsIn";

const card = (id: string, kind: Card["kind"], repoPath: string, worktree?: string): Card =>
  ({ id, kind, repoId: "r", repoName: "r", repoPath, worktree, x: 0, y: 0, w: 1, h: 1 });

describe("cardsIn", () => {
  it("finds cards working in a folder or below it, whatever the slashes or case", () => {
    const cards = [
      card("ch", "changes", "F:/r", "F:\\wt\\side"),
      card("diff", "diff", "F:/r", "f:/WT/side"),
      card("term", "terminal", "F:/wt/side/sub"),
      card("other", "changes", "F:/r", "F:/wt/side-2"),
      card("main", "worktrees", "F:/r"),
      card("hist", "graph", "F:/wt/side"),
    ];
    expect(cardsIn(cards, "F:/wt/side").map((c) => c.id)).toEqual(["ch", "diff", "term", "hist"]);
  });
});
