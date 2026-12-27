import { useRef, type CSSProperties } from "react";
import { DrawnProvider } from "./Drawn";
import { NodeResizer, type NodeProps } from "@xyflow/react";
import type { CardNode } from "./nodes";
import { useBoard } from "./context";
import { ChangesCard } from "../cards/changes/ChangesCard";
import { DiffCard } from "../cards/DiffCard";
import { GraphCard } from "../cards/GraphCard";
import { PrCard } from "../cards/PrCard";
import { WorktreeCard } from "../cards/WorktreeCard";
import { TerminalCard } from "../cards/TerminalCard";
import { KIND_NAME, useChanged, useNeeds } from "./needs";
import { repoColor } from "../ui/repoColor";
import { useSpotWorktree } from "./tracker";

/** The box around every card: resize edges, a strip in the repository's colour, a border tinted by the card's
 * state, the right content for its kind, and the name face shown when zoomed far out. */
export function CardFrame({ data, positionAbsoluteX, positionAbsoluteY, width, height }: NodeProps<CardNode>) {
  const box = useRef<HTMLDivElement>(null);
  // a repo group's Changes spot shows the picked worktree, or the one that most needs the user
  const shown = useSpotWorktree(data.card.repoPath, data.card.worktree, Boolean(data.card.spot));
  const card = shown === data.card.worktree ? data.card : { ...data.card, worktree: shown };
  const needs = useNeeds(card.id);
  const changed = useChanged(card.kind === "changes" ? card.worktree : undefined);
  const { relayout } = useBoard();
  const big = card.kind === "changes" || card.kind === "terminal" ? (card.branch ?? card.worktree?.split(/[\\/]/).pop() ?? KIND_NAME[card.kind]) : KIND_NAME[card.kind];
  return (
    <>
      {/* outside the card box: the card clips its edges and its content would cover the handles */}
      <NodeResizer minWidth={256} minHeight={192} onResizeEnd={() => relayout(card.id)} />
      <div ref={box} className={`card${needs ? ` tone-${needs}` : ""}`} style={{ "--repo": `var(--repo-${repoColor(card.repoPath)})` } as CSSProperties}>
      <DrawnProvider card={{ x: positionAbsoluteX, y: positionAbsoluteY, w: width ?? data.card.w, h: height ?? data.card.h }} box={box}>
      {/* a new worktree in the spot is a new card: its draft and selection are its own */}
      {card.kind === "changes" && <ChangesCard key={card.worktree} card={card} />}
      {card.kind === "diff" && <DiffCard card={card} />}
      {card.kind === "graph" && <GraphCard card={card} />}
      {card.kind === "worktrees" && <WorktreeCard card={card} />}
      {card.kind === "terminal" && <TerminalCard card={card} />}
      {card.kind === "pr" && <PrCard card={card} />}
      </DrawnProvider>
      {/* the name face that fades in when zoomed far out; it is also a drag handle */}
      <div className="far-face" aria-hidden="true">
        <div className="far-name">
          <b>{big}</b>
          <span><i />{card.repoName}</span>
          {changed ? <em className={`pill ${needs ?? "changes"}`}>{changed} changed</em> : null}
        </div>
      </div>
      </div>
    </>
  );
}
