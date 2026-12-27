/** Arrows at the edge of the canvas pointing to cards just opened off screen. Each goes away once
 * half its card is on screen; clicking one glides the view to the card. */
import { useEffect, useState, type RefObject } from "react";
import { useReactFlow, useViewport } from "@xyflow/react";
import type { Card } from "../types";
import { edgePoint, visibleShare } from "./arrows";
import { KIND_NAME } from "./needs";
import { Icon } from "../ui/Icon";

const INSET = 28;
const SPREAD = 40;

/** `ids` are the cards to point at; `onSeen` gets the ones now on screen, to stop pointing at. */
export function OffscreenArrows({ ids, pane, onSeen }: { ids: string[]; pane: RefObject<HTMLDivElement | null>; onSeen: (ids: string[]) => void }) {
  const flow = useReactFlow();
  const { x, y, zoom } = useViewport();
  const [, redraw] = useState(0);
  useEffect(() => {
    const again = () => redraw((n) => n + 1);
    window.addEventListener("resize", again);
    return () => window.removeEventListener("resize", again);
  }, []);

  const el = pane.current;
  const size = { w: el?.clientWidth ?? 0, h: el?.clientHeight ?? 0 };
  const seen: string[] = [];
  const arrows: { id: string; to: string; name: string; at: { x: number; y: number; angle: number }; side: string }[] = [];
  for (const id of ids) {
    const node = flow.getInternalNode(id);
    // the canvas learns of a new card a render after the board does; a closed card just gets no arrow
    if (!node) continue;
    // a card in a collapsed group is hidden: point at its group
    const target = node.hidden && node.parentId ? flow.getInternalNode(node.parentId) : node;
    const w = target?.measured.width;
    const h = target?.measured.height;
    if (!target || !w || !h || !size.w) continue;
    const p = target.internals.positionAbsolute;
    const rect = { x: p.x * zoom + x, y: p.y * zoom + y, w: w * zoom, h: h * zoom };
    if (visibleShare(rect, size) >= 0.5) {
      seen.push(id);
      continue;
    }
    const card = (node.data as { card?: Card }).card;
    const name = card ? `${KIND_NAME[card.kind]} · ${card.branch ?? card.repoName}` : "New card";
    const at = edgePoint(rect, size, INSET);
    // arrows pointing the same way stack along the edge instead of covering each other
    const onSide = at.x <= INSET + 1 || at.x >= size.w - INSET - 1;
    while (arrows.some((a) => Math.hypot(a.at.x - at.x, a.at.y - at.y) < SPREAD)) {
      if (onSide) at.y = at.y + SPREAD > size.h - INSET ? at.y - 2 * SPREAD : at.y + SPREAD;
      else at.x = at.x + SPREAD > size.w - INSET ? at.x - 2 * SPREAD : at.x + SPREAD;
    }
    // the pill reaches inward from the edge it sits on, so it is never cut off
    const side = at.x <= INSET + 1 ? "l" : at.x >= size.w - INSET - 1 ? "r" : at.y <= INSET + 1 ? "t" : "b";
    arrows.push({ id, to: target.id, name, at, side });
  }

  const key = seen.join(",");
  useEffect(() => {
    if (key) onSeen(key.split(","));
  }, [key, onSeen]);

  return (
    <>
      {arrows.map((a) => (
        <button
          key={a.id}
          type="button"
          className={`offarrow ${a.side}`}
          style={{ left: a.at.x, top: a.at.y }}
          aria-label={`Go to ${a.name}, opened off screen`}
          onClick={() => flow.fitView({ nodes: [{ id: a.to }], duration: 500, maxZoom: 1, padding: "20%" })}
        >
          <span className="tip" style={{ transform: `rotate(${a.at.angle + 90}deg)` }}>
            <Icon name="ci-arrow-up" />
          </span>
          <span className="name">{a.name}</span>
        </button>
      ))}
    </>
  );
}
