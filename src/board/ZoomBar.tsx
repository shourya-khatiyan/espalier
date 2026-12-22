/** Canvas zoom controls: the zoom bar, keys, Ctrl+wheel and pinch, the minimap and the dot grid. */
import { useEffect, useState, type RefObject } from "react";
import { Background, MiniMap, useReactFlow, useViewportStore, type ReactFlowInstance } from "@xyflow/react";
import { ChevronDown, Map as MapIcon, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { IconButton, MenuButton, Tooltip, type MenuItem } from "../ui/kit";
import { atLimit, gridGap, stepZoom, wheelZoom, zoomAround } from "./zoom";
import { farT, fitZoom } from "./farZoom";

const MINI_KEY = "espalier.minimap";
/** Shows every card: between 75% and 100% zoom (see `fitZoom`), centred on each side that fits; a side that
 * does not fit starts at its first card, and the rest is a pan away. */
export function fitAll(flow: ReactFlowInstance, pane: HTMLElement, animate = true) {
  const nodes = flow.getNodes().filter((n) => !n.hidden);
  if (!nodes.length) return;
  const b = flow.getNodesBounds(nodes);
  const r = pane.getBoundingClientRect();
  const zoom = fitZoom(b.width, r.width, b.height, r.height);
  const place = (start: number, size: number, view: number) => (size * zoom <= view ? (view - size * zoom) / 2 : 24) - start * zoom;
  void flow.setViewport({ x: place(b.x, b.width, r.width), y: place(b.y, b.height, r.height), zoom }, { duration: animate ? duration() : 0 });
}

/** 200 ms moves, or none when the system asks for reduced motion. */
export const duration = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200);

/** True when the key press belongs to a text field or a list that handles its own keys. */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** The dot grid; its spacing grows as you zoom out so the dots never crowd. */
export function Grid() {
  const zoom = useViewportStore((s) => s.transform[2]);
  return <Background gap={gridGap(zoom)} />;
}

/** Zoom bar, the Arrange menu (`arrange`), and the minimap for the canvas inside `pane`. Must sit inside <ReactFlow>. */
export function ZoomBar({ pane, arrange }: { pane: RefObject<HTMLDivElement | null>; arrange: MenuItem[] }) {
  const flow = useReactFlow();
  const zoom = useViewportStore((s) => s.transform[2]);
  // the minimap covers cards, so it starts hidden
  const [mini, setMini] = useState(localStorage.getItem(MINI_KEY) === "on");

  // the far-zoom crossfade reads --z and --t from the canvas; at t = 1 the cards stop rendering
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const t = farT(zoom);
    el.style.setProperty("--z", String(zoom));
    el.style.setProperty("--t", String(t));
    el.classList.toggle("far", t === 1);
  }, [zoom, pane]);

  const center = () => {
    const r = pane.current!.getBoundingClientRect();
    return { x: r.width / 2, y: r.height / 2 };
  };
  const step = (dir: 1 | -1) => flow.setViewport(zoomAround(flow.getViewport(), stepZoom(flow.getZoom(), dir), center()), { duration: duration() });
  const limit = atLimit(zoom);
  const reset = () => flow.setViewport(zoomAround(flow.getViewport(), 1, center()), { duration: duration() });
  const fit = () => fitAll(flow, pane.current!);
  const toggleMini = () =>
    setMini((on) => {
      localStorage.setItem(MINI_KEY, on ? "off" : "on");
      return !on;
    });

  // ctrl+wheel and trackpad pinch (sent as ctrl+wheel) zoom around the pointer, even over a card
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      const r = el.getBoundingClientRect();
      flow.setViewport(wheelZoom(flow.getViewport(), e.deltaY, { x: e.clientX - r.left, y: e.clientY - r.top }));
    };
    el.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => el.removeEventListener("wheel", onWheel, { capture: true });
  }, [flow, pane]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.altKey) return;
      const ctrl = e.ctrlKey || e.metaKey;
      let act: (() => void) | null = null;
      if (ctrl && (e.key === "=" || e.key === "+")) act = () => step(1);
      else if (ctrl && (e.key === "-" || e.key === "_")) act = () => step(-1);
      else if (ctrl && e.key === "0") act = reset;
      else if (!ctrl && e.shiftKey && e.code === "Digit1") act = fit;
      else if (!ctrl && !e.shiftKey && e.key.toLowerCase() === "m") act = toggleMini;
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      {mini && (
        <MiniMap
          className="mini"
          pannable
          ariaLabel="Minimap: click to jump"
          onClick={(_, p) => flow.setCenter(p.x, p.y, { zoom: flow.getZoom(), duration: duration() })}
        />
      )}
      <div className="zoomdock">
      <MenuButton className="k-btn k-secondary k-sm arrange" label="Arrange cards" tooltip={false} items={arrange}>
        Arrange
        <ChevronDown size={14} aria-hidden />
      </MenuButton>
      <div className="zoom" role="toolbar" aria-label="Zoom">
        <IconButton label="Zoom out" shortcut="Ctrl+−" icon={ZoomOut} disabled={limit.min} onClick={() => step(-1)} />
        <Tooltip label="Reset to 100%" shortcut="Ctrl+0">
          <button type="button" className="zlabel num" onClick={reset}>
            {Math.round(zoom * 100)}%
          </button>
        </Tooltip>
        <IconButton label="Zoom in" shortcut="Ctrl+=" icon={ZoomIn} disabled={limit.max} onClick={() => step(1)} />
        <span className="sep" />
        <IconButton label="Fit all cards" shortcut="Shift+1" icon={Maximize2} onClick={fit} />
        <IconButton label={mini ? "Hide the minimap" : "Show the minimap"} shortcut="M" icon={MapIcon} pressed={mini} onClick={toggleMini} />
      </div>
      </div>
    </>
  );
}

