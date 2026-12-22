/** A file's diff docked on the right of the board, which stays usable beside it. */
import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronUp, FileText, Minus, Pin, Plus, Undo2, X } from "lucide-react";
import { Button, IconButton } from "../ui/kit";
import { openInEditor } from "../api";
import { useBoard } from "../board/context";
import { useAction } from "../cards/useAction";
import { DiffView, ModeSwitch, targetLabel, useDiffMode } from "../cards/DiffView";
import { Icon } from "../ui/Icon";
import { fileIcon } from "../ui/fileIcon";
import type { DiffRequest } from "./context";
import { liveNeighbour } from "./fileNav";

const WIDTH_KEY = "espalier.diffWidth";
/** The panel's width kept between 360 px and 80% of the window; 45% when never resized. */
const clampWidth = (w: number) => Math.round(Math.min(window.innerWidth * 0.8, Math.max(360, w)));
const savedWidth = () => clampWidth(Number(localStorage.getItem(WIDTH_KEY)) || window.innerWidth * 0.45);

/** True when a key press belongs to a text field, a terminal or an open dialog. */
const busyKeys = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return Boolean(t?.closest?.("input, textarea, select, [contenteditable], .xterm") || document.querySelector(".k-dialog, .k-menu"));
};

/** The docked diff for `req`: Stage / Unstage / Discard when the card gave them, ↑ ↓ (or `[` `]`) through the card's
 * files, Pin as a card, and ✕ or Esc to close. */
export function DiffPanel({ req, onClose }: { req: DiffRequest; onClose: () => void }) {
  const { target, from, stat, code, files: shown, live, go, worktreeLabel, act } = req;
  const [inline, toggle] = useDiffMode();
  const { theme, pinDiff } = useBoard();
  const { run } = useAction(() => {});
  const [width, setWidth] = useState(savedWidth);
  const [busy, setBusy] = useState(false);
  const name = target.path.slice(target.path.lastIndexOf("/") + 1);
  const dir = target.path.slice(0, Math.max(target.path.lastIndexOf("/"), 0));
  // a new or deleted file has only one side, so it is always shown inline
  const oneSided = code === "A" || code === "U" || code === "D";
  // the card's files as they are now (staging moves a file to the other list), else the list the panel opened with
  const files = live?.() ?? shown;
  const step = (dir: 1 | -1) => (go ? liveNeighbour(live?.() ?? shown, shown, target.path, dir) : null);
  const prev = step(-1);
  const next = step(1);
  const at = files.indexOf(target.path);

  /** Runs a file action; when it went ahead, shows the next file (or the one before), else closes. */
  const after = async (job?: () => Promise<boolean>) => {
    if (!job || busy) return;
    setBusy(true);
    const ok = await job().finally(() => setBusy(false));
    if (!ok) return;
    const to = step(1) ?? step(-1);
    if (to && go) go(to);
    else onClose();
  };

  // the zoom bar and minimap move left of the panel while it is open
  useEffect(() => {
    document.documentElement.style.setProperty("--panel-w", `${width}px`);
    return () => void document.documentElement.style.removeProperty("--panel-w");
  }, [width]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busyKeys(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "]" && step(1)) go?.(step(1)!);
      else if (e.key === "[" && step(-1)) go?.(step(-1)!);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, go, onClose, target.path]);

  /** Dragging the left edge resizes the panel; the width is kept for next time. */
  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const edge = e.currentTarget;
    edge.setPointerCapture(e.pointerId);
    let last = width;
    const move = (m: PointerEvent) => setWidth((last = clampWidth(window.innerWidth - m.clientX)));
    const up = () => {
      edge.removeEventListener("pointermove", move);
      localStorage.setItem(WIDTH_KEY, String(last));
    };
    edge.addEventListener("pointermove", move);
    edge.addEventListener("pointerup", up, { once: true });
  };

  return (
    <aside className="diff-panel" style={{ width }} aria-label={`Diff of ${target.path}`}>
      <div className="diff-edge" role="separator" aria-orientation="vertical" aria-label="Resize the diff panel" onPointerDown={startResize} />
      <div className="dp-head">
        <Icon name={fileIcon(target.path)} />
        <span className="title" title={target.path}>{name} · {worktreeLabel}</span>
        <span className="where" title={dir}>{[dir, targetLabel(target)].filter(Boolean).join(" · ")}</span>
        {stat && (stat.added !== null || stat.deleted !== null) && (
          <span className="num stat">
            <span className="c-A">+{stat.added ?? 0}</span> <span className="c-D">−{stat.deleted ?? 0}</span>
          </span>
        )}
        <IconButton label="Close" shortcut="Esc" icon={X} onClick={onClose} />
      </div>
      <div className="dp-tools">
        {act?.stage && <Button size="sm" variant="primary" disabled={busy} onClick={() => void after(act.stage)}><Plus size={14} aria-hidden />Stage</Button>}
        {act?.unstage && <Button size="sm" disabled={busy} onClick={() => void after(act.unstage)}><Minus size={14} aria-hidden />Unstage</Button>}
        {act?.discard && <Button size="sm" variant="ghost" className="dp-danger" disabled={busy} onClick={() => void after(act.discard)}><Undo2 size={14} aria-hidden />Discard…</Button>}
        {go && files.length > 1 && (
          <span className="dp-nav">
            <IconButton size={24} label="Previous file" shortcut="[" icon={ChevronUp} disabled={!prev} onClick={() => { const to = step(-1); if (to) go(to); }} />
            <span className="num">{at >= 0 ? at + 1 : "–"} of {files.length}</span>
            <IconButton size={24} label="Next file" shortcut="]" icon={ChevronDown} disabled={!next} onClick={() => { const to = step(1); if (to) go(to); }} />
          </span>
        )}
        <span className="spacer" />
        {!oneSided && <ModeSwitch inline={inline} toggle={toggle} />}
        {"worktree" in target && (
          <IconButton size={24} label="Open in editor" icon={FileText} onClick={() => run("Opening", () => openInEditor(target.worktree, target.path))} />
        )}
        <Button size="sm" variant="ghost" onClick={() => (pinDiff(from, target), onClose())}><Pin size={14} aria-hidden />Pin</Button>
      </div>
      <DiffView target={target} inline={inline || oneSided} theme={theme} />
    </aside>
  );
}
