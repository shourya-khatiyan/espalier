import { describe, expect, it } from "vitest";
import type { Card } from "../types";
import { tidy } from "./tidy";

const card = (id: string, x: number, y: number, more: Partial<Card> = {}): Card => ({
  id, kind: "changes", repoId: "r", repoName: "r", repoPath: "r", x, y, w: 355, h: 500, ...more,
});

const overlaps = (a: Card, b: Card) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const messy = [
  card("c", 900, 40),
  card("a", 3, 7),
  card("diff-a", 2000, 0, { kind: "diff", source: "a", w: 640 }),
  card("b", 10, 30, { h: 701 }),
];

describe("tidy", () => {
  it("leaves no overlap", () => {
    const out = tidy(messy, 1200);
    for (const a of out) for (const b of out) if (a !== b) expect(overlaps(a, b)).toBe(false);
  });

  it("keeps left to right order", () => {
    const out = tidy(messy, 5000);
    const ids = [...out].sort((a, b) => a.x - b.x).map((c) => c.id);
    expect(ids).toEqual(["a", "diff-a", "b", "c"]);
  });

  it("keeps a diff right of the card that opened it", () => {
    const out = tidy(messy, 5000);
    const a = out.find((c) => c.id === "a")!;
    const d = out.find((c) => c.id === "diff-a")!;
    expect(d.y).toBe(a.y);
    expect(d.x).toBeGreaterThanOrEqual(a.x + a.w);
  });

  it("uses positions that are multiples of 16", () => {
    for (const c of tidy(messy, 1200)) {
      expect(c.x % 16).toBe(0);
      expect(c.y % 16).toBe(0);
    }
  });
});
