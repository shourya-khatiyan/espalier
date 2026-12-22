import { describe, expect, it } from "vitest";
import { freeSpot, settle, type Box } from "./settle";

const at = (moves: Map<string, { x: number; y: number }>, id: string) => moves.get(id);

describe("settle", () => {
  it("moves nothing when nothing overlaps", () => {
    const boxes: Box[] = [{ id: "a", x: 0, y: 0, w: 100, h: 100 }, { id: "b", x: 200, y: 0, w: 100, h: 100 }];
    expect(settle(boxes, ["a"], 16).size).toBe(0);
  });

  it("pushes a hit neighbour just enough, the shorter way", () => {
    // a grew to 150 wide and now overlaps b by 66 to the right; pushing b down would be 116
    const boxes: Box[] = [{ id: "a", x: 0, y: 0, w: 150, h: 100 }, { id: "b", x: 100, y: 0, w: 100, h: 100 }];
    expect(at(settle(boxes, ["a"], 16), "b")).toEqual({ x: 166, y: 0 });
    // a grew taller instead: b below is pushed down
    const tall: Box[] = [{ id: "a", x: 0, y: 0, w: 100, h: 300 }, { id: "b", x: 0, y: 200, w: 100, h: 100 }];
    expect(at(settle(tall, ["a"], 16), "b")).toEqual({ x: 0, y: 316 });
  });

  it("cascades: what a pushed box then hits moves too, and the anchor never moves", () => {
    const boxes: Box[] = [
      { id: "a", x: 0, y: 0, w: 100, h: 300 },
      { id: "b", x: 0, y: 250, w: 100, h: 100 },
      { id: "c", x: 0, y: 380, w: 100, h: 100 },
    ];
    const moves = settle(boxes, ["a"], 16);
    expect(moves.has("a")).toBe(false);
    expect(at(moves, "b")).toEqual({ x: 0, y: 316 });
    expect(at(moves, "c")).toEqual({ x: 0, y: 432 });
  });

  it("leaves boxes that only sit near each other", () => {
    const boxes: Box[] = [{ id: "a", x: 0, y: 0, w: 100, h: 100 }, { id: "b", x: 116, y: 0, w: 100, h: 100 }];
    expect(settle(boxes, ["a"], 16).size).toBe(0);
  });
});

describe("freeSpot", () => {
  const tall = { id: "t", x: 16, y: 52, w: 300, h: 600 };
  const short = { id: "s", x: 332, y: 52, w: 300, h: 200 };

  it("uses the space beside a tall box under a short one", () => {
    // the red area: right of the tall card, below the short one
    const p = freeSpot([tall, short], { w: 300, h: 300 }, { x: 332, y: 100 }, 16, { x: 16, y: 52 });
    expect(p).toEqual({ x: 332, y: 268 });
  });

  it("goes right of the source first, then below, never overlapping", () => {
    expect(freeSpot([short], { w: 200, h: 100 }, { x: 648, y: 52 }, 16)).toEqual({ x: 648, y: 52 });
    const blocked = [short, { id: "r", x: 648, y: 52, w: 300, h: 300 }];
    const p = freeSpot(blocked, { w: 300, h: 100 }, { x: 648, y: 52 }, 16)!;
    expect(blocked.some((b) => p.x < b.x + b.w + 16 && b.x < p.x + 300 + 16 && p.y < b.y + b.h + 16 && b.y < p.y + 100 + 16)).toBe(false);
  });

  it("finds the corner right of one box and below another", () => {
    // the short box sits further right than the tall one's edge: the spot is right of tall AND below short
    const shortRight = { id: "s", x: 400, y: 52, w: 300, h: 200 };
    expect(freeSpot([tall, shortRight], { w: 300, h: 200 }, { x: 320, y: 60 }, 16, { x: 16, y: 52 })).toEqual({ x: 332, y: 268 });
  });

  it("keeps to the minimum corner", () => {
    expect(freeSpot([], { w: 100, h: 100 }, { x: -50, y: -50 }, 16, { x: 16, y: 52 })).toEqual({ x: 16, y: 52 });
  });
});
