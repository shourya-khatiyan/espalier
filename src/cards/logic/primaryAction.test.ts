import { describe, expect, it } from "vitest";
import { commitAllowed, primaryAction } from "./primaryAction";
import type { RepoStatus } from "../../types";

const st = (p: Partial<RepoStatus>): RepoStatus => ({ branch: "main", head: "abc", upstream: "origin/main", ahead: 0, behind: 0, conflicts: [], staged: [], changes: [], ...p });
const file = { path: "a", orig_path: null, code: "M", fingerprint: null, added: null, deleted: null };

describe("primaryAction", () => {
  it("is Sync when nothing is left to commit and the branch is ahead or behind", () => {
    expect(primaryAction(st({ ahead: 2, behind: 1 }), "")).toEqual({ kind: "sync", ahead: 2, behind: 1 });
    expect(primaryAction(st({ behind: 3 }), "")).toEqual({ kind: "sync", ahead: 0, behind: 3 });
  });
  it("is Publish for a branch with commits but no upstream", () => {
    expect(primaryAction(st({ upstream: null }), "")).toEqual({ kind: "publish" });
  });
  it("stays Commit when there are changes, a message, nothing to sync, no branch or no commits", () => {
    expect(primaryAction(st({ ahead: 1, changes: [file] }), "")).toEqual({ kind: "commit" });
    expect(primaryAction(st({ ahead: 1 }), "wip")).toEqual({ kind: "commit" });
    expect(primaryAction(st({}), "")).toEqual({ kind: "commit" });
    expect(primaryAction(st({ branch: null, upstream: null }), "")).toEqual({ kind: "commit" });
    expect(primaryAction(st({ head: null, upstream: null }), "")).toEqual({ kind: "commit" });
    expect(primaryAction(null, "")).toEqual({ kind: "commit" });
  });
});

describe("commitAllowed", () => {
  it("needs a message and something to commit", () => {
    expect(commitAllowed("", 1, 0)).toEqual({ ok: false, hint: "Write a message first" });
    expect(commitAllowed("  \n", 0, 2)).toEqual({ ok: false, hint: "Write a message first" });
    expect(commitAllowed("fix", 0, 0)).toEqual({ ok: false, hint: "Nothing to commit" });
    expect(commitAllowed("fix", 1, 0)).toEqual({ ok: true });
    expect(commitAllowed("fix", 0, 3)).toEqual({ ok: true });
  });
});
