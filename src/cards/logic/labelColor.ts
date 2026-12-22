/** Readable colours for GitHub label chips on the dark and light card. */

type Rgb = [number, number, number];

const CARD: Record<"dark" | "light", Rgb> = { dark: [0x16, 0x1a, 0x21], light: [0xff, 0xff, 0xff] };
const FILL = 0.18;

const parse = (hex: string): Rgb | null => {
  const h = hex.replace(/^#/, "");
  return /^[0-9a-f]{6}$/i.test(h) ? [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb : null;
};
const toHex = (c: Rgb) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;

function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(parse(a)!), luminance(parse(b)!)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Chip colours for a label: a faint fill and border of its colour, and text in its colour,
 * moved toward white (dark theme) or black (light theme) until it reaches 4.5:1 on the chip. Bad input is grey. */
export function labelStyle(hex: string, theme: "dark" | "light"): { color: string; background: string; borderColor: string } {
  const c = parse(hex) ?? [0x8b, 0x94, 0x9e];
  const chip = toHex(mix(CARD[theme], c, FILL));
  const toward: Rgb = theme === "dark" ? [255, 255, 255] : [0, 0, 0];
  let text = c;
  for (let t = 0.05; contrast(toHex(text), chip) < 4.5 && t <= 1; t += 0.05) text = mix(c, toward, t);
  const rgb = c.join(", ");
  return { color: toHex(text), background: `rgba(${rgb}, ${FILL})`, borderColor: `rgba(${rgb}, 0.4)` };
}
