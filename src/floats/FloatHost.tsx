/** Holds the open floats and gives the board a way to open them. */
import { useMemo, useState, type ReactNode } from "react";
import { FloatsContext, type FloatRequest, type Floats } from "./context";
import { CommitFloat } from "./CommitFloat";
import { CompareFloat } from "./CompareFloat";
import { DiffPanel } from "./DiffPanel";

type Open = { [K in FloatRequest["kind"]]?: Extract<FloatRequest, { kind: K }> };

/** Provides `useFloats` to `children` and draws the open floats above them, one of each kind, and the docked
 * diff panel. The panel comes last, so a diff opened from a commit or compare panel sits on top of it. */
export function FloatHost({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open>({});
  const floats = useMemo<Floats>(
    () => ({
      show: (req) => setOpen((o) => ({ ...o, [req.kind]: req })),
      close: () => setOpen({}),
    }),
    [],
  );
  const shut = (kind: FloatRequest["kind"]) => () => setOpen((o) => ({ ...o, [kind]: undefined }));
  return (
    <FloatsContext.Provider value={floats}>
      {children}
      {open.compare && <CompareFloat key={open.compare.repoPath} req={open.compare} onClose={shut("compare")} />}
      {open.commit && <CommitFloat key={open.commit.commit.oid} req={open.commit} onClose={shut("commit")} />}
      {open.diff && <DiffPanel req={open.diff} onClose={shut("diff")} />}
    </FloatsContext.Provider>
  );
}
