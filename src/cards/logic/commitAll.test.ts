import { describe, expect, it } from "vitest";
import type { FileEntry, RepoStatus } from "../../types";
import { commitAllPaths } from "./commitAll";

const f = (path: string, code = "M"): FileEntry => ({ path, orig_path: null, code, fingerprint: "file:1:1", added: null, deleted: null });
const st = (over: Partial<RepoStatus>): RepoStatus => ({ branch: "main", upstream: null, ahead: 0, behind: 0, detached: false, unborn: false, conflicts: [], staged: [], changes: [], ...over } as RepoStatus);

describe("commit all", () => {
  it("stages exactly the files the user was shown", () => {
    expect(commitAllPaths(st({ changes: [f("a.ts"), f("gone.ts", "D"), f("new.ts", "U")] }))).toEqual(["a.ts", "gone.ts", "new.ts"]);
  });

  it("refuses while conflicts are unresolved", () => {
    expect(commitAllPaths(st({ conflicts: [f("x.ts", "C")], changes: [f("a.ts")] }))).toBeTypeOf("string");
  });
});
