/** Popup menus: the ⋯ menus, dropdown buttons and right-click menus, with submenus and keyboard support. */
import { Menu as Base } from "@base-ui/react/menu";
import { Check, ChevronRight, type LucideIcon } from "lucide-react";
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import type { MenuItem } from "./menuModel";
import { Tooltip } from "./Tooltip";

/** One row's leading icon: a tick for checked items, else the item's own icon, else empty space. */
function Lead({ item }: { item: { icon?: LucideIcon; checked?: boolean } }) {
  const Glyph = item.checked ? Check : item.icon;
  return Glyph ? <Glyph className="k-mi-ic" size={16} strokeWidth={1.75} aria-hidden /> : <span />;
}

/** The rows of a menu popup, recursing into submenus. */
function Items({ items }: { items: MenuItem[] }) {
  return items.map((item, i) => {
    if (item.kind === "sep") return <Base.Separator key={i} className="k-msep" />;
    if (item.kind === "sub") {
      return (
        <Base.SubmenuRoot key={i}>
          <Base.SubmenuTrigger className="k-mi">
            <Lead item={item} />
            <span>{item.label}</span>
            <ChevronRight className="k-mi-ic" size={14} aria-hidden />
          </Base.SubmenuTrigger>
          <Base.Portal>
            <Base.Positioner className="k-layer" sideOffset={2} alignOffset={-5} collisionPadding={8}>
              <Base.Popup className="k-menu">
                <Items items={item.items} />
              </Base.Popup>
            </Base.Positioner>
          </Base.Portal>
        </Base.SubmenuRoot>
      );
    }
    const body = (
      <>
        <Lead item={item} />
        <span>{item.label}</span>
        {item.shortcut ? <kbd className="k-kbd">{item.shortcut}</kbd> : <span />}
      </>
    );
    const cls = `k-mi${item.danger ? " k-danger" : ""}`;
    const row =
      item.checked === undefined ? (
        <Base.Item key={i} className={cls} disabled={!!item.disabled} onClick={item.run} label={item.label}>
          {body}
        </Base.Item>
      ) : (
        <Base.CheckboxItem key={i} className={cls} disabled={!!item.disabled} checked={item.checked} onCheckedChange={item.run} closeOnClick label={item.label}>
          {body}
        </Base.CheckboxItem>
      );
    const tip = typeof item.disabled === "string" ? item.disabled : item.tip;
    return tip ? (
      <Tooltip key={i} label={tip}>
        {row}
      </Tooltip>
    ) : (
      row
    );
  });
}

/** The popup part shared by every menu. `anchor` places it at a point instead of under its trigger. */
function Popup({ items, anchor }: { items: MenuItem[]; anchor?: { getBoundingClientRect: () => DOMRect } }) {
  return (
    <Base.Portal>
      <Base.Positioner className="k-layer" anchor={anchor} side="bottom" align={anchor ? "start" : "end"} sideOffset={anchor ? 0 : 4} collisionPadding={8}>
        <Base.Popup className="k-menu" onContextMenu={(e) => e.preventDefault()}>
          <Items items={items} />
        </Base.Popup>
      </Base.Positioner>
    </Base.Portal>
  );
}

/** A button that opens `items` below itself on click. `label` is its accessible name and, unless the button
 * shows its own text (`tooltip={false}`), its tooltip. */
export function MenuButton({ items, label, children, className = "k-ibtn k-s28", tooltip = true }: {
  items: MenuItem[]; label: string; children: ReactNode; className?: string; tooltip?: boolean;
}) {
  const trigger = <Base.Trigger className={className} aria-label={label}>{children}</Base.Trigger>;
  return (
    <Base.Root>
      {tooltip ? <Tooltip label={label}>{trigger}</Tooltip> : trigger}
      <Popup items={items} />
    </Base.Root>
  );
}

/** Right-click menus: render `menu` somewhere, call `open(event, items)` from `onContextMenu`. `open` also takes a
 * screen point, for menus opened from code. */
export function useContextMenu(): [ReactNode, (at: MouseEvent | { x: number; y: number }, items: MenuItem[]) => void] {
  const [state, setState] = useState<{ items: MenuItem[]; x: number; y: number } | null>(null);
  const anchor = useMemo(
    () => state && { getBoundingClientRect: () => DOMRect.fromRect({ x: state.x, y: state.y, width: 0, height: 0 }) },
    [state],
  );
  const open = (at: MouseEvent | { x: number; y: number }, items: MenuItem[]) => {
    if ("clientX" in at) {
      at.preventDefault();
      at.stopPropagation();
    }
    setState("clientX" in at ? { items, x: at.clientX, y: at.clientY } : { items, ...at });
  };
  const menu = state && anchor && (
    <Base.Root open onOpenChange={(o) => !o && setState(null)}>
      <Popup items={state.items} anchor={anchor} />
    </Base.Root>
  );
  return [menu, open];
}
