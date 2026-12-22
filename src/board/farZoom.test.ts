import { describe, expect, it } from "vitest";
import { FADE, FAR, farT, fitZoom } from "./farZoom";

describe("far zoom", () => {
  it("farT is 0 above 56%, 1 at 50% or less and linear between", () => {
    expect([FAR, FADE]).toEqual([0.5, 0.56]);
    expect(farT(1)).toBe(0);
    expect(farT(0.56)).toBe(0);
    expect(farT(0.53)).toBeCloseTo(0.5);
    expect(farT(0.5)).toBe(1);
    expect(farT(0.2)).toBe(1);
  });

  it("fitZoom never goes below 75% or above 100%", () => {
    expect(fitZoom(10_000, 1000)).toBe(0.75);
    expect(fitZoom(400, 1000)).toBe(1);
    expect(fitZoom(1000, 900)).toBeGreaterThan(0.75);
    expect(fitZoom(1000, 900)).toBeLessThan(0.9);
    // the taller side wins when height is given
    expect(fitZoom(400, 1000, 4000, 800)).toBe(0.75);
  });
});
