/** An on/off switch for settings. */
import { Switch as Base } from "@base-ui/react/switch";

/** A switch named `label` for screen readers; put the visible label next to it. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <Base.Root className="k-switch" checked={checked} onCheckedChange={(on) => onChange(on)} aria-label={label}>
      <Base.Thumb className="k-thumb" />
    </Base.Root>
  );
}
