import { describe, expect, it } from "vitest";
import { cardLabel, rankPalette, type PaletteItem } from "./paletteRank";
import type { Card } from "../types";

const item = (label: string, group: PaletteItem["group"] = "Cards"): PaletteItem => ({ id: label, group, label, icon: "x", run: () => {} });

describe("palette ranking", () => {
  it("rankPalette orders prefix, substring, subsequence and honours >", () => {
    const items = [item("Graph aiclone"), item("main changes"), item("fix/agent work"), item("Add card", "Commands"), item("Tidy cards", "Commands")];
    // word prefix, then substring, then letters in order
    const tiers = [item("my app"), item("Kumar dev"), item("main changes"), item("other")];
    expect(rankPalette("ma", tiers).map((i) => i.label)).toEqual(["main changes", "Kumar dev", "my app"]);
    expect(rankPalette("card", items).map((i) => i.label)).toEqual(["Add card", "Tidy cards"]);
    expect(rankPalette("aic", items).map((i) => i.label)).toEqual(["Graph aiclone", "main changes"]);
    expect(rankPalette("", items)).toEqual(items);
    expect(rankPalette(">", items).map((i) => i.label)).toEqual(["Add card", "Tidy cards"]);
    expect(rankPalette("> tid", items).map((i) => i.label)).toEqual(["Tidy cards"]);
    // a substring inside a word ranks below a word prefix
    expect(rankPalette("ag", [item("manage"), item("agent")]).map((i) => i.label)).toEqual(["agent", "manage"]);
  });

  it("git actions show only once something is typed", () => {
    const pull: PaletteItem = { ...item("Pull demo/agent-a", "Worktrees"), git: true };
    const items = [item("Add card", "Commands"), pull];
    expect(rankPalette("", items).map((i) => i.label)).toEqual(["Add card"]);
    expect(rankPalette(">", items).map((i) => i.label)).toEqual(["Add card"]);
    expect(rankPalette("pull", items).map((i) => i.label)).toEqual(["Pull demo/agent-a"]);
  });

  it("cardLabel reads branch · repo", () => {
    const base: Card = { id: "1", kind: "changes", repoId: "r", repoName: "aiclone", repoPath: "F:/aiclone", x: 0, y: 0, w: 1, h: 1 };
    expect(cardLabel({ ...base, branch: "demo/agent-a", worktree: "F:/aiclone-agent-a" })).toBe("demo/agent-a · aiclone");
    expect(cardLabel({ ...base, worktree: "F:/aiclone-agent-b" })).toBe("aiclone-agent-b · aiclone");
    expect(cardLabel({ ...base, kind: "graph" })).toBe("History · aiclone");
  });
});
