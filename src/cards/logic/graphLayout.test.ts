import { describe, expect, it } from "vitest";
import { LANE_COLORS, layoutGraph, type GraphCommit } from "./graphLayout";

const c = (oid: string, ...parents: string[]): GraphCommit => ({ oid, parents });

describe("layoutGraph", () => {
  it("keeps linear history in lane 0", () => {
    const rows = layoutGraph([c("c", "b"), c("b", "a"), c("a")]);
    expect(rows.map((r) => r.lane)).toEqual([0, 0, 0]);
    expect(rows[0].edges).toEqual([{ from: 0, to: 0, color: rows[0].color }]);
    expect(rows[2].edges).toEqual([]);
  });

  it("opens and closes a second lane for a merge", () => {
    const rows = layoutGraph([c("m", "main", "side"), c("side", "base"), c("main", "base"), c("base")]);
    expect(rows.map((r) => r.lane)).toEqual([0, 1, 0, 0]);
    expect(rows[0].edges.map((e) => [e.from, e.to])).toEqual([[0, 0], [0, 1]]);
    // both lanes end at the base commit, which sits in lane 0
    expect(rows[2].edges.map((e) => [e.from, e.to])).toEqual([[0, 0], [1, 0]]);
    expect(rows[1].color).not.toBe(rows[0].color);
  });

  it("opens two lanes for an octopus merge", () => {
    const rows = layoutGraph([c("m", "a", "b", "c"), c("a"), c("b"), c("c")]);
    expect(rows[0].edges.map((e) => e.to)).toEqual([0, 1, 2]);
    expect(rows.map((r) => r.lane)).toEqual([0, 0, 1, 2]);
  });

  it("gives a parent outside the loaded page a lane that keeps going", () => {
    const rows = layoutGraph([c("b", "a")]);
    expect(rows[0].edges).toEqual([{ from: 0, to: 0, color: rows[0].color }]);
  });

  it("draws a merge into a lane that already waits for the parent", () => {
    const rows = layoutGraph([c("x", "b"), c("m", "a", "b"), c("a", "b"), c("b")]);
    expect(rows[1].lane).toBe(1);
    expect(rows[1].edges.map((e) => [e.from, e.to])).toEqual([[0, 0], [1, 0], [1, 1]]);
  });

  it("reuses a freed lane", () => {
    const rows = layoutGraph([c("m", "x", "y"), c("y", "z"), c("x", "z"), c("z", "w"), c("n", "w"), c("w")]);
    expect(Math.max(...rows.map((r) => r.lane))).toBeLessThanOrEqual(1);
  });

  it("graphLayout gives each lane a stable colour index", () => {
    // main gets twelve short side branches merged one after another
    const commits: GraphCommit[] = [];
    for (let i = 12; i > 0; i--) {
      commits.push({ oid: `m${i}`, parents: [`m${i - 1}`, `s${i}`] });
      commits.push({ oid: `s${i}`, parents: [`m${i - 1}`] });
    }
    commits.push({ oid: "m0", parents: [] });
    const rows = layoutGraph(commits);
    const mainRows = rows.filter((_, i) => commits[i].oid.startsWith("m"));
    expect(new Set(mainRows.map((r) => r.color))).toEqual(new Set([0]));
    for (const r of rows) {
      expect(r.color).toBeLessThan(LANE_COLORS);
      for (const e of r.edges) expect(e.color).toBeLessThan(LANE_COLORS);
    }
    // loading more history never changes the colours already shown
    expect(layoutGraph(commits.slice(0, 9)).map((r) => r.color)).toEqual(rows.slice(0, 9).map((r) => r.color));
  });
});
