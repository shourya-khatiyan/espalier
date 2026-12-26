import { describe, expect, it } from "vitest";
// @ts-expect-error type error without @types/node package
import { readFileSync } from "node:fs";

// vitest blanks css imports, so the file is read from disk (tests run from the repo root)
const css: string = readFileSync("src/theme.css", "utf8");

/** Relative luminance of a #rrggbb colour (WCAG 2). */
function lum(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two #rrggbb colours. */
function ratio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** `pct`% of `top` laid over `under`, like color-mix with transparent on a solid surface. */
function blend(top: string, under: string, pct: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const mix = (i: number) => Math.round(ch(top, i) * pct + ch(under, i) * (1 - pct));
  return "#" + [1, 3, 5].map((i) => mix(i).toString(16).padStart(2, "0")).join("");
}

/** The custom properties set in one theme block of theme.css. */
function tokens(theme: "dark" | "light"): Record<string, string> {
  const block = css.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`))![1];
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const softPct = Number(css.match(/--st-changes-soft:\s*color-mix\(in srgb, var\(--st-changes\)\s*(\d+)%/)![1]) / 100;
const inkPct = Number(css.match(/\.pill\.changes\s*\{[^}]*color: color-mix\(in srgb, var\(--st-changes\)\s*(\d+)%/)![1]) / 100;
const chipPct = Number(css.match(/\.ref\.local\s*\{[^}]*currentColor\s*(\d+)%/)![1]) / 100;

describe.each(["dark", "light"] as const)("%s theme contrast", (theme) => {
  const t = tokens(theme);

  it.each(["--card", "--card-head", "--hover", "--canvas", "--field"])("--text-3 on %s is at least 4.5:1", (surface) => {
    expect(ratio(t["--text-3"], t[surface])).toBeGreaterThanOrEqual(4.5);
  });

  it.each([0, 1, 2, 3, 4, 5, 6])("--ref-%i on --card and on its own chip tint is at least 4.5:1", (n) => {
    const ref = t[`--ref-${n}`];
    expect(ratio(ref, t["--card"])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(ref, blend(ref, t["--card"], chipPct))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["working", "done", "changes", "new", "quiet", "conflict"])("--st-%s on --card is at least 4.5:1", (s) => {
    expect(ratio(t[`--st-${s}`], t["--card"])).toBeGreaterThanOrEqual(4.5);
  });

  it("accent text on cards and ink on the accent fill are at least 4.5:1", () => {
    expect(ratio(t["--accent"], t["--card"])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(t["--accent-ink"], t["--accent-fill"])).toBeGreaterThanOrEqual(4.5);
  });

  it("ink on the danger fill is at least 4.5:1", () => {
    expect(ratio(t["--danger-ink"], t["--danger-fill"])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["changes", "done", "conflict"])("the %s state pill (colour on its soft fill) is at least 4.5:1", (s) => {
    const ink = blend(t[`--st-${s}`], t["--text"], inkPct);
    expect(ratio(ink, blend(t[`--st-${s}`], t["--card-head"], softPct))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["add", "mod", "del", "ren", "conf"])("a file name in --%s on a selected row is at least 4.5:1", (s) => {
    const [r, g, b, a] = t["--accent-soft"].match(/[\d.]+/g)!.map(Number);
    const accent = "#" + [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("");
    expect(ratio(t[`--${s}`], blend(accent, t["--card"], a))).toBeGreaterThanOrEqual(4.5);
  });

  it("defines all eight repo colours", () => {
    for (let n = 0; n < 8; n++) expect(t[`--repo-${n}`]).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
