/** The terminal panel, loaded (with xterm.js) the first time a terminal is shown. */
import { lazy, Suspense, type ComponentProps } from "react";

const Panel = lazy(() => import("./TerminalPanel").then((m) => ({ default: m.TerminalPanel })));

/** `TerminalPanel` behind an empty panel while its code loads. Takes the same props. */
export function LazyTerminal(props: ComponentProps<typeof Panel>) {
  return (
    <Suspense fallback={<div className="term-panel" />}>
      <Panel {...props} />
    </Suspense>
  );
}
