/** A row of tabs; the caller shows the content for the chosen one. */
import { Tabs as Base } from "@base-ui/react/tabs";
import type { ReactNode } from "react";

/** Tabs for `options`, with a sliding underline under the chosen one. `label` names the tab list. */
export function Tabs<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <Base.Root value={value} onValueChange={(v) => onChange(v as T)}>
      <Base.List className="k-tabs" aria-label={label}>
        {options.map((o) => (
          <Base.Tab key={o.value} value={o.value} className="k-tab">
            {o.label}
          </Base.Tab>
        ))}
        <Base.Indicator className="k-tab-line" />
      </Base.List>
    </Base.Root>
  );
}
