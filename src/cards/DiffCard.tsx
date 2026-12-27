/** A diff pinned to the canvas as a card, next to the card it came from. */
import { FileText } from "lucide-react";
import { IconButton } from "../ui/kit";
import type { Card } from "../types";
import { openInEditor } from "../api";
import { useBoard } from "../board/context";
import { CardHeader } from "../board/CardHeader";
import { DiffView, ModeSwitch, targetLabel, useDiffMode } from "./DiffView";
import { useAction } from "./useAction";
import { Drawn } from "../board/Drawn";

/** Old and new version of one file, side by side or inline. */
export function DiffCard({ card }: { card: Card }) {
  const target = card.target;
  const [inline, toggle] = useDiffMode();
  const { theme } = useBoard();
  const { run } = useAction(() => {});
  const path = target?.path ?? "";
  return (
    <>
      <CardHeader id={card.id} kind="diff" title={path.slice(path.lastIndexOf("/") + 1)} repo={{ name: card.repoName, path: card.repoPath }} meta={target ? `${targetLabel(target)} · ${path}` : ""}>
        {target && "worktree" in target && (
          <IconButton label="Open in editor" icon={FileText} onClick={() => run("Opening", () => openInEditor(target.worktree, target.path))} />
        )}
        <ModeSwitch inline={inline} toggle={toggle} />
      </CardHeader>
      <div className="card-body nodrag nowheel nopan"><Drawn>{target && <DiffView target={target} inline={inline} theme={theme} />}</Drawn></div>
    </>
  );
}
