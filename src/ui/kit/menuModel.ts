/** The shape of a menu, kept apart from how it is drawn so it can be built and tested as plain data. */
import type { LucideIcon } from "lucide-react";

/** An action, a separator line, or a submenu. A `disabled` string is the reason, shown as a tooltip; `tip`
 * explains an enabled item the same way. */
export type MenuItem =
  | {
      kind: "item";
      label: string;
      icon?: LucideIcon;
      shortcut?: string;
      disabled?: string | true;
      danger?: boolean;
      checked?: boolean;
      tip?: string;
      run: () => void;
    }
  | { kind: "sep" }
  | { kind: "sub"; label: string; icon?: LucideIcon; items: MenuItem[] };

/** A titled group of items, as menus were written before submenus. */
export type MenuSection = { title: string; items: MenuItem[] };

/** Flattens sections into one menu: sections named in `inline` come first as plain items, each group split by a
 * separator; every other section becomes a submenu after them. Empty sections are dropped. */
export function fromSections(sections: MenuSection[], inline: string[]): MenuItem[] {
  const full = sections.filter((s) => s.items.length > 0);
  const out: MenuItem[] = [];
  for (const s of full.filter((s) => inline.includes(s.title))) {
    if (out.length) out.push({ kind: "sep" });
    out.push(...s.items);
  }
  const subs = full.filter((s) => !inline.includes(s.title));
  if (out.length && subs.length) out.push({ kind: "sep" });
  for (const s of subs) out.push({ kind: "sub", label: s.title, items: s.items });
  return out;
}
