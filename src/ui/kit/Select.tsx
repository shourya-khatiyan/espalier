/** A dropdown for choosing one value from a short list. */
import { Select as Base } from "@base-ui/react/select";
import { Check, ChevronsUpDown } from "lucide-react";

/** Picks one of `options`; `label` is the accessible name (show a visible label beside it too). */
export function Select<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <Base.Root items={options} value={value} onValueChange={(v) => v !== null && onChange(v as T)}>
      <Base.Trigger className="k-btn k-secondary k-select" aria-label={label}>
        <Base.Value />
        <Base.Icon className="k-select-ic">
          <ChevronsUpDown size={14} aria-hidden />
        </Base.Icon>
      </Base.Trigger>
      <Base.Portal>
        <Base.Positioner className="k-layer" sideOffset={4} collisionPadding={8}>
          <Base.Popup className="k-menu k-select-pop">
            <Base.List>
              {options.map((o) => (
                <Base.Item key={o.value} value={o.value} className="k-mi">
                  <Base.ItemIndicator className="k-mi-ic" render={<Check size={16} strokeWidth={1.75} />} keepMounted={false} />
                  <Base.ItemText>{o.label}</Base.ItemText>
                  <span />
                </Base.Item>
              ))}
            </Base.List>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
