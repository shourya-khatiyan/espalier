import { describe, expect, it } from "vitest";
import { commitAllConfirm, discardConfirm, dropStashConfirm, removeWorktreeConfirm } from "./confirms";

describe("confirm boxes", () => {
  it("discard names the count, lists the files and is a danger action", () => {
    const opts = discardConfirm([{ path: "a.ts" }, { path: "src/b.ts" }, { path: "c.md" }]);
    expect(opts.title).toBe("Discard changes in 3 files?");
    expect(opts.files).toEqual(["a.ts", "src/b.ts", "c.md"]);
    expect(opts.danger).toBe(true);
    expect(opts.confirmLabel).toBe("Discard");
    expect(opts.body).toMatch(/undo/i);
    expect(discardConfirm([{ path: "a.ts" }]).title).toBe("Discard changes in 1 file?");
  });

  it("stash drop quotes the stash and warns it cannot be undone", () => {
    const opts = dropStashConfirm("WIP on main: fix");
    expect(opts.title).toBe("Drop this stash?");
    expect(opts.body).toContain('"WIP on main: fix"');
    expect(opts.body).toMatch(/cannot be undone/);
    expect(opts.danger).toBe(true);
    expect(opts.confirmLabel).toBe("Drop stash");
  });

  it("worktree delete keeps the branch and lists the cards that will close", () => {
    const opts = removeWorktreeConfirm("F:/r-agent-a", "demo/agent-a", ["Changes", "Terminal · r"]);
    expect(opts.title).toBe("Delete this worktree's folder?");
    expect(opts.body).toContain("F:/r-agent-a");
    expect(opts.body).toContain('The branch "demo/agent-a" stays, with all its commits.');
    expect(opts.body).toMatch(/These cards will close/);
    expect(opts.body).toMatch(/cannot be undone/);
    expect(opts.files).toEqual(["Changes", "Terminal · r"]);
    expect(opts.danger).toBe(true);
    expect(opts.confirmLabel).toBe("Delete folder");
    expect(removeWorktreeConfirm("F:/x", "b", []).files).toBeUndefined();
  });

  it("commit-all says nothing is staged and lists the new files it will add", () => {
    const opts = commitAllConfirm(4, ["new.ts", "other.ts"]);
    expect(opts.title).toBe("Stage all 4 changes and commit?");
    expect(opts.body).toMatch(/Nothing is staged/);
    expect(opts.body).toMatch(/2 new files/);
    expect(opts.files).toEqual(["new.ts", "other.ts"]);
    expect(opts.danger).toBeFalsy();
    expect(opts.confirmLabel).toBe("Stage all and commit");
    expect(commitAllConfirm(1, []).files).toBeUndefined();
  });
});
