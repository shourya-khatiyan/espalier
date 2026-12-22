import { describe, expect, it } from "vitest";
import { mergeSummary } from "./mergeBox";

const files = (over: Partial<{ conflicts: string[]; mergeable: string; merge_state: string }>) => ({
  merge: { tree: "t", conflicts: over.conflicts ?? [] },
  mergeable: over.mergeable ?? "MERGEABLE",
  merge_state: over.merge_state ?? "CLEAN",
});

describe("mergeSummary", () => {
  it("names the conflicting files first", () => {
    const s = mergeSummary(files({ conflicts: ["a.ts", "b.ts"], mergeable: "CONFLICTING", merge_state: "DIRTY" }), "dev");
    expect(s.tone).toBe("bad");
    expect(s.title).toBe("This branch has conflicts that must be resolved");
    expect(s.detail).toBe("2 files conflict with dev.");
  });
  it("is clean when nothing blocks it", () => {
    expect(mergeSummary(files({}), "dev")).toEqual({ tone: "ok", title: "No conflicts with base branch", detail: "Merging can be performed automatically." });
  });
  it("says why a conflict-free merge is still held back", () => {
    expect(mergeSummary(files({ merge_state: "BLOCKED" }), "dev").detail).toBe("Merging is blocked until required reviews or checks pass.");
    expect(mergeSummary(files({ merge_state: "BEHIND" }), "dev").detail).toBe("This branch is behind dev.");
    expect(mergeSummary(files({ merge_state: "UNSTABLE" }), "dev").tone).toBe("warn");
    expect(mergeSummary(files({ mergeable: "UNKNOWN", merge_state: "UNKNOWN" }), "dev").detail).toBe("GitHub is still checking.");
  });
  it("trusts the fresh local merge when GitHub still reports old conflicts", () => {
    const s = mergeSummary(files({ mergeable: "CONFLICTING", merge_state: "DIRTY" }), "dev");
    expect(s.tone).toBe("warn");
  });
});
