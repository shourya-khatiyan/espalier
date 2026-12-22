import { describe, expect, it } from "vitest";
import { boardNameError, EMPTY, freeName, readBoards } from "./boardStore";

const card = { id: "1", kind: "changes", repoId: "r", repoName: "r", repoPath: "/r", worktree: "/gone", x: 0, y: 0, w: 1, h: 1 };

describe("saved boards", () => {
  it("starts fresh when nothing is saved yet", () => {
    expect(readBoards(null)).toEqual(EMPTY);
  });

  it("refuses saved data of an unknown shape, so it is never overwritten", () => {
    expect(readBoards({ boards: "x" })).toBeNull();
    expect(readBoards({ current: "a", boards: [] })).toBeNull();
  });

  it("keeps a card whose repository is gone", () => {
    const saved = readBoards({ current: "a", boards: [{ name: "a", cards: [card] }] })!;
    expect(saved.boards[0].cards).toHaveLength(1);
  });

  it("drops a broken card and repairs the current board name", () => {
    const saved = readBoards({ current: "missing", boards: [{ name: "a", cards: [card, { id: 2 }] }] })!;
    expect(saved.current).toBe("a");
    expect(saved.boards[0].cards).toHaveLength(1);
  });

  it("v1 boards and orphan cards load", () => {
    const v1 = readBoards({ current: "a", boards: [{ name: "a", cards: [card] }] })!;
    expect(v1.boards[0].groups).toEqual([]);
    const group = { id: "g", title: "", color: null, collapsed: false, x: 0, y: 0 };
    const saved = readBoards({
      current: "a",
      boards: [{ name: "a", groups: [group, { id: 5 }], cards: [{ ...card, groupId: "g", order: 0 }, { ...card, id: "2", groupId: "nope", order: 1 }] }],
    })!;
    expect(saved.boards[0].groups).toEqual([group]);
    expect(saved.boards[0].cards[0].groupId).toBe("g");
    expect(saved.boards[0].cards[1].groupId).toBeUndefined();
  });

  it("finds a free name", () => {
    expect(freeName({ current: "Board 1", boards: [{ name: "Board 1", cards: [] }, { name: "Board 3", cards: [] }] })).toBe("Board 4");
  });

  it("names a board after its first repository", () => {
    expect(freeName(EMPTY, "ai")).toBe("ai");
    expect(freeName({ current: "ai", boards: [{ name: "ai", cards: [] }] }, "ai")).toBe("ai 2");
  });

  it("boardNameError refuses empty and used names", () => {
    expect(boardNameError("  ", ["a"])).toBe("Type a name");
    expect(boardNameError("a", ["a", "b"])).toBe("A board called \"a\" already exists");
    expect(boardNameError("c", ["a", "b"])).toBeNull();
  });
});
