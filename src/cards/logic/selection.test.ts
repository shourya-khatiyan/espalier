import { describe, expect, it } from "vitest";
import { select } from "./selection";

const order = ["a", "b", "c", "d", "e"];
const none = { ctrl: false, shift: false };

describe("file selection", () => {
  it("select: ctrl toggles, shift selects the range from the anchor, plain click selects one", () => {
    let s = select(new Set(), order, "b", none, null);
    expect([...s.sel]).toEqual(["b"]);
    s = select(s.sel, order, "d", { ctrl: true, shift: false }, s.anchor);
    expect([...s.sel].sort()).toEqual(["b", "d"]);
    s = select(s.sel, order, "b", { ctrl: true, shift: false }, s.anchor);
    expect([...s.sel]).toEqual(["d"]);
    s = select(s.sel, order, "a", { ctrl: false, shift: true }, "d");
    expect([...s.sel].sort()).toEqual(["a", "b", "c", "d"]);
    expect(s.anchor).toBe("d");
    s = select(s.sel, order, "e", none, s.anchor);
    expect([...s.sel]).toEqual(["e"]);
  });

  it("shift with a missing anchor selects just the clicked file", () => {
    const s = select(new Set(), order, "c", { ctrl: false, shift: true }, "gone");
    expect([...s.sel]).toEqual(["c"]);
  });
});
