/** In-app confirm and alert boxes that replace the operating system's ones. Call `confirm`/`alert` from anywhere;
 * `<ConfirmHost/>` (mounted once in App) shows them one at a time. */
import { AlertDialog as Base } from "@base-ui/react/alert-dialog";
import { useEffect, useRef, useState } from "react";
import { Button } from "./Button";

/** What a confirm box says. `files` are listed under the body and `details` shown as raw text; `danger` makes
 * the confirm button red and puts the keyboard focus on Cancel. */
export type ConfirmOpts = { title: string; body?: string; files?: string[]; details?: string; confirmLabel: string; danger?: boolean };

type Request = ConfirmOpts & { alert?: boolean; done: (ok: boolean) => void };

const queue: Request[] = [];
let wake: (() => void) | null = null;

function push(r: Request) {
  queue.push(r);
  wake?.();
}

/** Asks a yes/no question in the app. Resolves true only when the user presses the confirm button. */
export function confirm(opts: ConfirmOpts): Promise<boolean> {
  return new Promise((done) => push({ ...opts, done }));
}

/** Tells the user something that needs no choice. Resolves when they close it. */
export function alert(opts: { title: string; body: string; details?: string }): Promise<void> {
  return new Promise((done) => push({ ...opts, confirmLabel: "OK", alert: true, done: () => done() }));
}

const SHOWN_FILES = 8;

/** Renders the waiting confirm and alert boxes. Mount once. */
export function ConfirmHost() {
  const [current, setCurrent] = useState<Request | null>(null);
  const [open, setOpen] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const answered = useRef(false);

  useEffect(() => {
    const next = () => {
      if (current || !queue.length) return;
      answered.current = false;
      setCurrent(queue.shift()!);
      setOpen(true);
    };
    wake = next;
    next();
    return () => void (wake = null);
  }, [current]);

  const answer = (ok: boolean) => {
    if (!current || answered.current) return;
    answered.current = true;
    current.done(ok);
    setOpen(false);
  };

  const r = current;
  const files = r?.files ?? [];
  return (
    <Base.Root open={open} onOpenChange={(o) => !o && answer(false)} onOpenChangeComplete={(o) => !o && setCurrent(null)}>
      <Base.Portal>
        <Base.Backdrop className="k-scrim" />
        {r && (
          <Base.Popup className="k-dialog k-sm" initialFocus={r.danger ? cancel : true}>
            <div className="k-dialog-head">
              <Base.Title className="k-dialog-title">{r.title}</Base.Title>
            </div>
            {(r.body || files.length > 0 || r.details) && (
              <div className="k-dialog-body">
                {r.body && <Base.Description className="k-dialog-text">{r.body}</Base.Description>}
                {r.details && <pre className="k-pre">{r.details}</pre>}
                {files.length > 0 && (
                  <ul className="k-files">
                    {files.slice(0, SHOWN_FILES).map((f, i) => <li key={i} title={f}>{f}</li>)}
                    {files.length > SHOWN_FILES && <li className="k-more">and {files.length - SHOWN_FILES} more</li>}
                  </ul>
                )}
              </div>
            )}
            <div className="k-dialog-foot">
              {!r.alert && <Button ref={cancel} onClick={() => answer(false)}>Cancel</Button>}
              <Button variant={r.danger ? "danger" : "primary"} onClick={() => answer(true)}>{r.confirmLabel}</Button>
            </div>
          </Base.Popup>
        )}
      </Base.Portal>
    </Base.Root>
  );
}
