import { describe, expect, it } from "vitest";
import { guides } from "./guides";

describe("alignment guides", () => {
  it("guides snap to the nearest edge or centre within 6px", () => {
    const other = { x: 100, y: 100, w: 200, h: 100 };
    // left edges 4px apart: snaps left to 100 and draws a vertical line there
    const a = guides({ x: 104, y: 400, w: 50, h: 50 }, [other]);
    expect(a.x).toBe(100);
    expect(a.y).toBeNull();
    expect(a.lines).toContainEqual({ x1: 100, y1: 100, x2: 100, y2: 450 });
    // centres: 155+25 = 180 vs 200 is too far; 197+25 = 222... right edge 247 vs 300 no; centre 222 vs 200 no
    expect(guides({ x: 400, y: 400, w: 50, h: 50 }, [other])).toEqual({ x: null, y: null, lines: [] });
    // moving right edge to other's right edge (300) wins over a farther centre match
    const b = guides({ x: 245, y: 130, w: 50, h: 40 }, [other]);
    expect(b.x).toBe(250);
    // vertical centre: 130 + 20 = 150 equals other's centre 150 already
    expect(b.y).toBe(130);
    // beyond the threshold nothing snaps
    expect(guides({ x: 107, y: 400, w: 50, h: 50 }, [other]).x).toBeNull();
  });
});
