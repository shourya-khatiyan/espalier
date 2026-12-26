/** The in-card terminal: a header button that shows or hides it, and the panel itself. */
import { useReactFlow } from "@xyflow/react";
import type { Card } from "../../types";
import { useBoard } from "../../board/context";
import { SquareTerminal } from "lucide-react";
import { IconButton } from "../../ui/kit";
import { LazyTerminal } from "./LazyTerminal";
import { shellKey, useRunning } from "./termStore";
import { Drawn } from "../../board/Drawn";

/** Extra height and least width a card gets while its terminal shows; the least card height. */
const TERMINAL_ROOM = 280;
const TERMINAL_WIDTH = 520;
const MIN_H = 192;

/** Returns the toggle `button` for the card header and the `panel` to put at the card's bottom.
 * Showing the terminal grows the card to make room; hiding it shrinks the card back. `folder` is
 * where the shell starts. */
export function useCardTerminal(card: Card, folder: string | undefined, title: string) {
  const { updateCard } = useBoard();
  const flow = useReactFlow();
  const running = useRunning(folder ? shellKey(card, folder) : "");
  const toggle = () => {
    const open = !card.terminal;
    const node = flow.getNode(card.id);
    const [w, h] = [node?.width ?? card.w, node?.height ?? card.h];
    updateCard(card.id, {
      terminal: open,
      h: Math.max(MIN_H, h + (open ? TERMINAL_ROOM : -TERMINAL_ROOM)),
      w: open ? Math.max(w, TERMINAL_WIDTH) : w,
    });
  };
  const button = (
    <IconButton
      className={running ? "dot" : ""}
      label={card.terminal ? "Hide terminal" : title}
      icon={SquareTerminal}
      pressed={Boolean(card.terminal)}
      disabled={!folder}
      onClick={toggle}
    />
  );
  const panel = card.terminal && folder ? <Drawn><LazyTerminal key={shellKey(card, folder)} cardId={shellKey(card, folder)} worktree={folder} onHide={toggle} /></Drawn> : null;
  return { button, panel };
}
