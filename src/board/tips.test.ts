import { describe, expect, it } from "vitest";
import { nextTip } from "./tips";

describe("one-time tips", () => {
  it("shows the palette tip on a first launch", () => {
    expect(nextTip([], { firstLaunch: true, hasRepoGroup: false })).toBe("palette");
  });
  it("shows the worktree tip once the palette tip is seen and a repo group is on the board", () => {
    expect(nextTip(["palette"], { firstLaunch: false, hasRepoGroup: true })).toBe("click-worktree");
    expect(nextTip(["palette"], { firstLaunch: false, hasRepoGroup: false })).toBeNull();
  });
  it("shows nothing once every tip is seen", () => {
    expect(nextTip(["palette", "click-worktree", "tray"], { firstLaunch: true, hasRepoGroup: true })).toBeNull();
  });
});
