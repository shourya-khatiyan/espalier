import { describe, expect, it } from "vitest";
import type { MenuItem } from "../../ui/kit";
import { changesMenu, commitMenu, rowMenu, type MoreActions } from "./menus";

const noop = () => {};
const fixture = (over: Partial<MoreActions> = {}): MoreActions => ({
  locked: false, hasChanges: true, hasStaged: true, hasStashes: true, view: "list", sort: "path", fresh: 0,
  sync: noop, pull: noop, pullRebase: noop, push: noop, fetch: noop, fetchPrune: noop,
  stageAll: noop, unstageAll: noop, discardAll: noop, undoCommit: noop,
  stash: noop, stashUntracked: noop, stashStaged: noop, applyLatest: noop, popLatest: noop,
  createBranch: noop, switchBranch: noop, setView: noop, setSort: noop, reveal: noop, openFolder: noop, markSeen: noop,
  ...over,
});
const labels = (items: MenuItem[]) => items.map((i) => (i.kind === "sep" ? "sep" : i.label));
const sub = (items: MenuItem[], label: string) => {
  const s = items.find((i) => i.kind === "sub" && i.label === label);
  if (s?.kind !== "sub") throw new Error(`no submenu ${label}`);
  return s.items;
};
const item = (items: MenuItem[], label: string) => {
  const i = items.find((x) => x.kind === "item" && x.label.startsWith(label));
  if (i?.kind !== "item") throw new Error(`no item ${label}`);
  return i;
};

describe("changesMenu", () => {
  it("puts sync and branch switching on top and everything else in submenus", () => {
    expect(labels(changesMenu(fixture()))).toEqual(["Pull", "Push", "Fetch", "Sync", "Switch branch…", "sep", "Commit", "Changes", "Stash", "Branch", "View", "Open"]);
  });

  it("moves Mark all seen into View with a reason when nothing is new", () => {
    const mark = item(sub(changesMenu(fixture()), "View"), "Mark all seen");
    expect(mark.disabled).toBe("Nothing new to mark");
    expect(item(sub(changesMenu(fixture({ fresh: 2 })), "View"), "Mark all seen").disabled).toBeUndefined();
  });

  it("explains why git actions are off while one runs", () => {
    expect(item(changesMenu(fixture({ locked: true })), "Pull").disabled).toMatch(/wait/i);
  });

  it("keeps rebase pull, prune fetch and the folder actions reachable", () => {
    const m = changesMenu(fixture());
    expect(labels(sub(m, "Branch"))).toEqual(expect.arrayContaining(["Create branch…", "Pull (rebase)", "Fetch (prune)"]));
    expect(labels(sub(m, "Open"))).toEqual(["Reveal in Explorer", "Open folder in editor"]);
  });
});

describe("commitMenu and rowMenu", () => {
  it("give reasons for disabled commit modes", () => {
    const amendStaged = item(commitMenu(noop, false, false, true), "Commit staged (amend)");
    expect(amendStaged.disabled).toBe("Nothing staged");
  });

  it("offer discard only for unstaged changes, as a danger item", () => {
    const base = { count: 1, locked: false, openChanges: noop, openFile: noop, stage: noop, unstage: noop, discard: noop, copyPath: noop, copyRelative: noop, reveal: noop, ignore: noop, selectAll: noop };
    expect(item(rowMenu({ ...base, section: "changes" }), "Discard").danger).toBe(true);
    expect(labels(rowMenu({ ...base, section: "staged" }))).not.toContain("Discard changes");
  });
});
