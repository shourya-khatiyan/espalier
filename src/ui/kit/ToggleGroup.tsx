/** A segmented control: a few buttons where exactly one is on. */
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup as Base } from "@base-ui/react/toggle-group";
import type { LucideIcon } from "lucide-react";
import { Tooltip } from "./Tooltip";

/** One choice in a ToggleGroup. With `iconOnly`, only the icon shows and `label` becomes its tooltip. */
export type ToggleOption<T extends string> = { value: T; label: string; icon?: LucideIcon; iconOnly?: boolean };

/** Picks exactly one of `options`; pressing the chosen one again keeps it. `label` names the group. */
export function ToggleGroup<T extends string>({ value, options, onChange, label }: {
  value: T; options: ToggleOption<T>[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <Base className="k-seg" value={[value]} onValueChange={(v) => v[0] && onChange(v[0] as T)} aria-label={label}>
      {options.map(({ value: v, label: l, icon: Glyph, iconOnly }) => {
        const item = (
          <Toggle key={v} value={v} className="k-seg-btn" aria-label={iconOnly ? l : undefined}>
            {Glyph && <Glyph size={15} strokeWidth={1.75} aria-hidden />}
            {!iconOnly && l}
          </Toggle>
        );
        return iconOnly ? <Tooltip key={v} label={l}>{item}</Tooltip> : item;
      })}
    </Base>
  );
}
