/** The body of a diff, shared by the floating diff and the pinned Diff card. */
import { lazy, Suspense, useState } from "react";
import type { DiffTarget } from "../types";
import { ToggleGroup } from "../ui/kit";

const MODE_KEY = "espalier.diffMode";

/** Side by side or inline, remembered across diffs. Returns [inline, toggle]. */
export function useDiffMode(): [boolean, () => void] {
  const [inline, setInline] = useState(localStorage.getItem(MODE_KEY) === "inline");
  const toggle = () => {
    localStorage.setItem(MODE_KEY, inline ? "split" : "inline");
    setInline(!inline);
  };
  return [inline, toggle];
}

/** Where a diff comes from, in words: "Changes", "Staged changes", "PR #12" or "Commit e81c4b0". */
export function targetLabel(target: DiffTarget): string {
  if ("worktree" in target) return target.side === "staged" ? "Staged changes" : "Changes";
  if ("pr" in target) return target.conflict ? `Conflict · PR #${target.pr} into its base` : `PR #${target.pr}`;
  return `Commit ${target.oid.slice(0, 7)}`;
}

/** The Side by side / Inline switch. */
export function ModeSwitch({ inline, toggle }: { inline: boolean; toggle: () => void }) {
  return (
    <ToggleGroup
      label="Diff layout"
      value={inline ? "inline" : "split"}
      onChange={(v) => (v === "inline") !== inline && toggle()}
      options={[{ value: "split", label: "Side by side" }, { value: "inline", label: "Inline" }]}
    />
  );
}

const DiffBody = lazy(() => import("./DiffBody"));

/** Old and new version of the file in `target`; the viewer is loaded the first time a diff is shown. */
export function DiffView(props: { target: DiffTarget; inline: boolean; theme: "dark" | "light" }) {
  return (
    <Suspense fallback={<p className="muted">Loading…</p>}>
      <DiffBody {...props} />
    </Suspense>
  );
}
