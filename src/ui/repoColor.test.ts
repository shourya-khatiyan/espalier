import { describe, expect, it } from "vitest";
import { repoColor } from "./repoColor";

describe("repoColor", () => {
  it("ignores case and slash direction", () => {
    expect(repoColor("F:/Code/api")).toBe(repoColor("f:\\code\\api"));
  });

  it("returns an integer from 0 to 7", () => {
    for (const p of ["", "C:/a", "/home/me/repo", "F:\\espalier"]) {
      const n = repoColor(p);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(7);
    }
  });

  it("spreads 20 paths over at least 5 colours", () => {
    const paths = Array.from({ length: 20 }, (_, i) => `F:/work/repo-${i}`);
    expect(new Set(paths.map(repoColor)).size).toBeGreaterThanOrEqual(5);
  });
});
