import { describe, expect, it } from "vitest";
import { atLimit, gridGap, MAX_ZOOM, MIN_ZOOM, stepZoom, visibleShare, wheelZoom, zoomAround, ZOOM_STEPS } from "./zoom";

// the board point under a screen point stays the same before and after
const boardPoint = (v: { x: number; y: number; zoom: number }, p: { x: number; y: number }) => ({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom });

describe("zoom", () => {
  it("zoomAround keeps the point under the pointer still", () => {
    const v = { x: 40, y: -20, zoom: 1 };
    const p = { x: 300, y: 200 };
    const next = zoomAround(v, 1.5, p);
    expect(next.zoom).toBe(1.5);
    expect(boardPoint(next, p).x).toBeCloseTo(boardPoint(v, p).x);
    expect(boardPoint(next, p).y).toBeCloseTo(boardPoint(v, p).y);
    expect(zoomAround(v, 9, p).zoom).toBe(MAX_ZOOM);
    expect(zoomAround(v, 0.01, p).zoom).toBe(MIN_ZOOM);
  });

  it("wheelZoom is about 14% per mouse notch and clamps to 20%–200%", () => {
    const v = { x: 0, y: 0, zoom: 1 };
    expect(wheelZoom(v, 100, { x: 0, y: 0 }).zoom).toBeCloseTo(Math.exp(-0.15));
    expect(wheelZoom(v, -100, { x: 0, y: 0 }).zoom).toBeCloseTo(Math.exp(0.15));
    // a trackpad pinch sends small deltas: small steps
    expect(wheelZoom(v, 4, { x: 0, y: 0 }).zoom).toBeCloseTo(Math.exp(-0.012));
    expect(wheelZoom({ x: 0, y: 0, zoom: 0.21 }, 100, { x: 0, y: 0 }).zoom).toBe(0.2);
    expect(wheelZoom({ x: 0, y: 0, zoom: 1.95 }, -100, { x: 0, y: 0 }).zoom).toBe(2);
  });

  it("stepZoom snaps to the next preset step and stops at the ends", () => {
    expect(ZOOM_STEPS).toEqual([0.25, 0.5, 0.75, 1, 1.5, 2]);
    expect(stepZoom(0.96, -1)).toBe(0.75);
    expect(stepZoom(0.96, 1)).toBe(1);
    expect(stepZoom(1, 1)).toBe(1.5);
    expect(stepZoom(0.25, -1)).toBe(0.25);
    expect(stepZoom(2, 1)).toBe(2);
    // a wheel zoom below the first step does not jump in when stepping out
    expect(stepZoom(0.2, -1)).toBe(0.2);
  });

  it("atLimit tells when a zoom button has nowhere to go", () => {
    expect(atLimit(0.25).min).toBe(true);
    expect(atLimit(0.2).min).toBe(true);
    expect(atLimit(1)).toEqual({ min: false, max: false });
    expect(atLimit(2).max).toBe(true);
  });

  it("visibleShare is the part of the cards' area inside the view", () => {
    const bounds = { x: 0, y: 0, width: 1000, height: 500 };
    expect(visibleShare({ x: 0, y: 0, zoom: 1 }, { width: 2000, height: 1000 }, bounds)).toBe(1);
    expect(visibleShare({ x: -500, y: 0, zoom: 1 }, { width: 2000, height: 1000 }, bounds)).toBe(0.5);
    expect(visibleShare({ x: 5000, y: 0, zoom: 1 }, { width: 2000, height: 1000 }, bounds)).toBe(0);
    expect(visibleShare({ x: 0, y: 0, zoom: 1 }, { width: 2000, height: 1000 }, { x: 0, y: 0, width: 0, height: 0 })).toBe(1);
  });

  it("gridGap doubles below 12px", () => {
    expect(gridGap(1)).toBe(16);
    expect(gridGap(0.75)).toBe(16);
    expect(gridGap(0.5)).toBe(32);
    expect(gridGap(0.2)).toBe(64);
    expect(gridGap(2)).toBe(16);
  });
});
