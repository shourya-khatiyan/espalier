/** Keeps a card's contents out of the page while the card is away from the view, to save memory.
 * The card itself stays, so its data, header and alerts keep working. */
import { createContext, useContext, useEffect, useState, type ReactNode, type RefObject } from "react";
import { useViewportStore } from "@xyflow/react";
import { isNear } from "./arrows";
import { FAR } from "./farZoom";

const DrawnContext = createContext(true);

/** True while `card` (a rectangle on the board) is in or near the view and not zoomed far out. A card
 * holding focus or typed text stays drawn, so nothing typed is lost. `box` is the card's element. */
function useDrawnState(card: { x: number; y: number; w: number; h: number }, box: RefObject<HTMLDivElement | null>): boolean {
  const near = useViewportStore((s) => s.transform[2] > FAR && isNear(card, s.transform, { w: s.width, h: s.height }));
  const [drawn, setDrawn] = useState(near);
  useEffect(() => {
    if (near) return setDrawn(true);
    const el = box.current;
    const fields = [...(el?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input:not([type]), input[type=text], input[type=search]") ?? [])];
    const focused = document.activeElement;
    const busy = fields.some((f) => f.value || f === focused);
    if (!busy) setDrawn(false);
  }, [near, box]);
  return near || drawn;
}

/** Tells everything inside one card whether to draw its contents. */
export function DrawnProvider({ card, box, children }: { card: { x: number; y: number; w: number; h: number }; box: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  return <DrawnContext.Provider value={useDrawnState(card, box)}>{children}</DrawnContext.Provider>;
}

/** Renders `children` only while the card around it is drawn. */
export function Drawn({ children }: { children: ReactNode }) {
  return useContext(DrawnContext) ? children : null;
}
