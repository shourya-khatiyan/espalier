import { describe, expect, it } from "vitest";
import { blockLabel } from "./blockLabel";

const lines = (n: number, edits: Record<number, string> = {}) => Array.from({ length: n }, (_, i) => edits[i + 1] ?? `line${i + 1}`);

describe("block labels", () => {
  it("blockLabel counts only changed lines", () => {
    const old = lines(20);
    // one line changed at 5: the hunk with 3 lines of context covers 2-8
    expect(blockLabel({ id: "a", old_start: 2, old_lines: 7, new_start: 2, new_lines: 7 }, old, lines(20, { 5: "X" }))).toBe("Line 5");
    // lines 10-12 changed: hunk covers 7-15
    expect(blockLabel({ id: "b", old_start: 7, old_lines: 9, new_start: 7, new_lines: 9 }, old, lines(20, { 10: "A", 11: "B", 12: "C" }))).toBe("Lines 10–12");
  });

  it("a block that only removes lines names them in the old file", () => {
    const old = lines(20);
    const now = [...old.slice(0, 9), ...old.slice(11)]; // lines 10 and 11 removed
    expect(blockLabel({ id: "c", old_start: 7, old_lines: 8, new_start: 7, new_lines: 6 }, old, now)).toBe("Removed lines 10–11");
  });

  it("a block at the top of a new file counts from line 1", () => {
    expect(blockLabel({ id: "d", old_start: 0, old_lines: 0, new_start: 1, new_lines: 2 }, [], ["a", "b"])).toBe("Lines 1–2");
  });
});
