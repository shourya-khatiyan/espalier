import { describe, expect, it } from "vitest";
import { draftOf, withDraft } from "./drafts";

describe("commit message drafts", () => {
  it("are kept per worktree, so a rebuilt window or a swapped spot gets the right one back", () => {
    const all = withDraft(withDraft({}, "F:/a", "fix: one"), "F:/b", "feat: two");
    expect(draftOf(JSON.stringify(all), "F:/a")).toBe("fix: one");
    expect(draftOf(JSON.stringify(all), "F:/b")).toBe("feat: two");
    expect(draftOf(JSON.stringify(all), "F:/c")).toBe("");
  });

  it("are cleared by an empty message, as after a commit", () => {
    expect(withDraft({ "F:/a": "fix: one", "F:/b": "x" }, "F:/a", "")).toEqual({ "F:/b": "x" });
  });

  it("read as empty when the stored text is missing or broken", () => {
    expect(draftOf(null, "F:/a")).toBe("");
    expect(draftOf("{not json", "F:/a")).toBe("");
    expect(draftOf('{"F:/a": 5}', "F:/a")).toBe("");
  });
});
