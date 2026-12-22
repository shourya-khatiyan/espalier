import { describe, expect, it } from "vitest";
import { fromSections, type MenuItem } from "./menuModel";

const item = (label: string): MenuItem => ({ kind: "item", label, run: () => {} });
const [a, b, c] = [item("a"), item("b"), item("c")];

describe("fromSections", () => {
  it("puts inline sections at the top level and the rest in submenus", () => {
    expect(fromSections([{ title: "Sync", items: [a, b] }, { title: "Stash", items: [c] }], ["Sync"])).toEqual([
      a,
      b,
      { kind: "sep" },
      { kind: "sub", label: "Stash", items: [c] },
    ]);
  });

  it("drops empty sections", () => {
    expect(fromSections([{ title: "Sync", items: [] }, { title: "Stash", items: [] }], ["Sync"])).toEqual([]);
    expect(fromSections([{ title: "Sync", items: [a] }, { title: "Empty", items: [] }], ["Sync"])).toEqual([a]);
  });

  it("makes every section a submenu with no leading separator when none are inline", () => {
    expect(fromSections([{ title: "Sync", items: [a] }, { title: "Stash", items: [c] }], [])).toEqual([
      { kind: "sub", label: "Sync", items: [a] },
      { kind: "sub", label: "Stash", items: [c] },
    ]);
  });

  it("separates two inline sections from each other", () => {
    expect(fromSections([{ title: "Sync", items: [a] }, { title: "More", items: [b] }], ["Sync", "More"])).toEqual([a, { kind: "sep" }, b]);
  });
});
