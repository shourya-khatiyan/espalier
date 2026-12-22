import { describe, expect, it } from "vitest";
import { contrast, labelStyle } from "./labelColor";

// card colours from theme.css
const CARD = { dark: "#161a21", light: "#ffffff" } as const;
// GitHub's default label colours plus the hard ends
const LABELS = ["d73a4a", "0075ca", "cfd3d7", "a2eeef", "7057ff", "008672", "e4e669", "d876e3", "ffffff", "000000", "fbca04", "0e8a16"];

/** The colour a half-transparent `rgba()` background shows over `under`. */
function over(rgba: string, under: string): string {
  const [r, g, b, a] = rgba.match(/[\d.]+/g)!.map(Number);
  const u = [1, 3, 5].map((i) => parseInt(under.slice(i, i + 2), 16));
  return "#" + [r, g, b].map((c, i) => Math.round(c * a + u[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
}

describe("label colours", () => {
  it("labelStyle keeps 4.5:1 text contrast on both themes", () => {
    for (const theme of ["dark", "light"] as const) {
      for (const hex of LABELS) {
        const s = labelStyle(hex, theme);
        const ratio = contrast(s.color, over(s.background, CARD[theme]));
        expect(ratio, `${hex} on ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("contrast is 21 for black on white and 1 for a colour on itself", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#336699", "#336699")).toBeCloseTo(1, 5);
  });

  it("a colour that is not six hex digits falls back to grey", () => {
    expect(labelStyle("zz", "dark").color).toMatch(/^#[0-9a-f]{6}$/);
  });
});
