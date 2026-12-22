/** An in-app "type a name" box that replaces the browser's prompt. Call `askName` from anywhere; `<NameHost/>`
 * (mounted once in App) shows one at a time. */
import { useEffect, useState } from "react";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

/** What the name box says. `check` returns why a name cannot be used (shown under the field) or null. */
export type NameOpts = { title: string; label: string; initial?: string; placeholder?: string; hint?: string; confirmLabel: string; check: (name: string) => string | null };

type Request = NameOpts & { done: (name: string | null) => void };

let show: ((r: Request) => void) | null = null;

/** Asks for a name. Resolves with the trimmed name, or null when cancelled (Esc, Cancel, close). */
export function askName(opts: NameOpts): Promise<string | null> {
  return new Promise((done) => (show ? show({ ...opts, done }) : done(null)));
}

/** Renders the waiting name box. Mount once. */
export function NameHost() {
  const [req, setReq] = useState<Request | null>(null);
  const [value, setValue] = useState("");
  const [tried, setTried] = useState(false);

  useEffect(() => {
    show = (r) => {
      setReq(r);
      setValue(r.initial ?? "");
      setTried(false);
    };
    return () => void (show = null);
  }, []);

  if (!req) return null;
  const error = req.check(value);
  // the error shows once the name is edited or submitted, so the box does not open red
  const shown = tried || value !== (req.initial ?? "") ? error : null;
  const finish = (name: string | null) => {
    req.done(name);
    setReq(null);
  };
  const submit = () => (error ? setTried(true) : finish(value.trim()));

  return (
    <Dialog
      open
      size="sm"
      title={req.title}
      onClose={() => finish(null)}
      footer={
        <>
          <Button onClick={() => finish(null)}>Cancel</Button>
          <Button variant="primary" onClick={submit}>{req.confirmLabel}</Button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="k-name">{req.label}</label>
        <div className={`input${shown ? " bad" : ""}`}>
          <input
            id="k-name"
            autoFocus
            value={value}
            placeholder={req.placeholder}
            aria-invalid={Boolean(shown)}
            aria-describedby="k-name-note"
            onChange={(e) => setValue(e.target.value)}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), submit())}
          />
        </div>
        <span id="k-name-note" className={shown ? "k-field-error" : ""}>{shown ?? req.hint ?? ""}</span>
      </div>
    </Dialog>
  );
}
