/** Floating panels over the canvas and the docked diff panel, one of each kind at a time. */
import { createContext, useContext } from "react";
import type { Commit, DiffTarget } from "../types";

/** Stage, Unstage and Discard for the file in the diff panel, run by the card it came from. Each resolves true
 * when it went ahead (Discard asks first), so the panel can move on to the next file. */
export type DiffActions = { stage?: () => Promise<boolean>; unstage?: () => Promise<boolean>; discard?: () => Promise<boolean> };

/** What to show in a float or the diff panel. A diff carries the card it came from (for "Pin"), the file's line counts
 * and status `code`, the card's files in on-screen order with `go` to open another of them, the worktree's name
 * for the header, and the file actions that apply. */
export type FloatRequest =
  | {
      kind: "diff"; target: DiffTarget; from: string; stat?: { added: number | null; deleted: number | null }; code?: string;
      files: string[]; live?: () => string[]; go?: (path: string) => void; worktreeLabel: string; act?: DiffActions;
    }
  /** The files of one commit, shown beside the row at `anchor`. */
  | { kind: "commit"; repoPath: string; commit: Commit; anchor: DOMRect; from: string }
  /** Two branches side by side; `head` starts as the branch the card shows, when it has one. */
  | { kind: "compare"; repoPath: string; head?: string };

export type DiffRequest = Extract<FloatRequest, { kind: "diff" }>;

export type Floats = {
  /** Shows the float, replacing any open float of the same kind. */
  show(req: FloatRequest): void;
  /** Closes every float. */
  close(): void;
};

export const FloatsContext = createContext<Floats | null>(null);

export function useFloats(): Floats {
  return useContext(FloatsContext)!;
}
