/** Multi-select of file rows with VS Code's click rules. */

/** Plain click selects one file; Ctrl toggles one; Shift selects the range from `anchor` in display `order`.
 * Returns the new selection and anchor. */
export function select(
  sel: Set<string>,
  order: string[],
  path: string,
  mods: { ctrl: boolean; shift: boolean },
  anchor: string | null,
): { sel: Set<string>; anchor: string } {
  if (mods.shift && anchor !== null && order.includes(anchor)) {
    const [a, b] = [order.indexOf(anchor), order.indexOf(path)].sort((x, y) => x - y);
    return { sel: new Set(order.slice(a, b + 1)), anchor };
  }
  if (mods.ctrl) {
    const next = new Set(sel);
    if (!next.delete(path)) next.add(path);
    return { sel: next, anchor: path };
  }
  return { sel: new Set([path]), anchor: path };
}
