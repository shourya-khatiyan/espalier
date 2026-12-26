import { describe, expect, it } from "vitest";
import { edgePoint, isNear, visibleShare } from "./arrows";

const pane = { w: 1000, h: 600 };

describe("visibleShare", () => {
  it("is the part of the card inside the pane", () => {
    expect(visibleShare({ x: 100, y: 100, w: 200, h: 100 }, pane)).toBe(1);
    expect(visibleShare({ x: 900, y: 100, w: 200, h: 100 }, pane)).toBe(0.5);
    expect(visibleShare({ x: 2000, y: 100, w: 200, h: 100 }, pane)).toBe(0);
  });
});

describe("edgePoint", () => {
  it("sits on the pane edge, inset, toward the card, with the angle to it", () => {
    // card far right, level with the centre: right edge, middle, pointing right
    expect(edgePoint({ x: 3000, y: 250, w: 200, h: 100 }, pane, 30)).toEqual({ x: 970, y: 300, angle: 0 });
    // card far above: top edge
    const up = edgePoint({ x: 450, y: -2000, w: 100, h: 100 }, pane, 30);
    expect(up.y).toBe(30);
    expect(up.x).toBeCloseTo(500);
    expect(up.angle).toBeCloseTo(-90);
    // card far down-left: on the left or bottom edge, never outside
    const p = edgePoint({ x: -5000, y: 5000, w: 100, h: 100 }, pane, 30);
    expect(p.x).toBeGreaterThanOrEqual(30);
    expect(p.y).toBeLessThanOrEqual(570);
  });
});

describe("isNear", () => {
  it("counts cards in the pane and just outside it, at the board's zoom and place", () => {
    const card = { x: 2000, y: 0, w: 200, h: 100 };
    expect(isNear(card, [0, 0, 1], pane)).toBe(false);
    expect(isNear(card, [-900, 0, 1], pane)).toBe(true);
    expect(isNear(card, [0, 0, 0.55], pane)).toBe(true);
    expect(isNear({ x: -300, y: 0, w: 200, h: 100 }, [0, 0, 1], pane)).toBe(true);
    expect(isNear(card, [-2000, 0, 1], { w: 0, h: 0 })).toBe(false);
  });
});
