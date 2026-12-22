import { describe, expect, it } from "vitest";
import type { FileEntry } from "../../types";
import { markSeen, unseen } from "./seen";

const f = (path: string, fingerprint: string | null): FileEntry => ({ path, orig_path: null, code: "M", fingerprint, added: null, deleted: null });

describe("change markers", () => {
  it("marks new and changed files", () => {
    const seen = { "a.ts": "file:1:1", "b.ts": "file:2:2" };
    const files = [f("a.ts", "file:1:1"), f("b.ts", "file:9:9"), f("c.ts", "file:3:3")];
    expect([...unseen(seen, files)].sort()).toEqual(["b.ts", "c.ts"]);
  });

  it("has nothing unseen right after marking all seen", () => {
    const files = [f("a.ts", "file:1:1"), f("gone.ts", null)];
    expect(unseen(markSeen({}, files), files).size).toBe(0);
  });

  it("forgets files that are no longer changed", () => {
    const seen = markSeen({ "old.ts": "file:1:1" }, [f("a.ts", "file:2:2")]);
    expect(Object.keys(seen)).toEqual(["a.ts"]);
  });
});
