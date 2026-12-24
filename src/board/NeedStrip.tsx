/** The top bar's "need you" strip: a counter and a chip per worktree that needs the user. A repo-group worktree's chip
 * shows it in its group's Changes spot; a loose card's chip jumps to the card. */
import type { Card } from "../types";
import { Tooltip } from "../ui/kit";
import { needItems, useSignals } from "./needs";
import { useTracker } from "./tracker";

/** How many chips show before the rest fold into "+N". */
const SHOWN = 4;

const WHY = { conflict: "has merge conflicts", done: "looks done", new: "is a new worktree" };

/** `cards` are the board's loose cards; `onJump` centres and flashes one; `onFocus` shows a worktree in its repo group.
 * Shows nothing while no worktree needs you. */
export function NeedStrip({ cards, onJump, onFocus }: { cards: Card[]; onJump: (id: string) => void; onFocus: (worktree: string) => void }) {
  const { needs } = useSignals();
  const list = needItems(useTracker(), cards, needs);
  if (!list.length) return null;
  const rest = list.length - SHOWN;
  return (
    <div className="needstrip" role="group" aria-label={`${list.length} need${list.length === 1 ? "s" : ""} you`}>
      <span className="needcount"><i aria-hidden />{list.length} need{list.length === 1 ? "s" : ""} you</span>
      {list.slice(0, SHOWN).map((item) => (
        <Tooltip key={item.key} label={`${item.label} ${WHY[item.tone]}. Click to show it.`}>
          <button type="button" className={`needchip ${item.tone}`} onClick={() => (item.cardId ? onJump(item.cardId) : onFocus(item.worktree!))}>
            <i aria-hidden />
            {item.label}
          </button>
        </Tooltip>
      ))}
      {rest > 0 && <span className="needmore">+{rest}</span>}
    </div>
  );
}
