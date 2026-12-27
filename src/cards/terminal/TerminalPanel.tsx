/** A shell for one card, shown at the bottom of the card (or filling a Terminal card). The shell keeps running when the
 * panel is hidden; "End" stops it. */
import { RefreshCw, Trash2, X } from "lucide-react";
import { IconButton } from "../../ui/kit";
import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { useBoard } from "../../board/context";
import { settingsNow, useSettings } from "../../board/settings";
import { Icon } from "../../ui/Icon";
import { attach, closeTerminal, resize, send } from "./termStore";

/** Terminal colours from the app's theme, read from the element's CSS variables. */
function colours(el: HTMLElement) {
  const v = (name: string) => getComputedStyle(el).getPropertyValue(name).trim();
  return { background: v("--card"), foreground: v("--text"), cursor: v("--accent"), selectionBackground: v("--accent-soft") };
}

/** The shell for card `cardId`, started in `worktree`. With `onHide`, a button hides the panel. */
export function TerminalPanel({ cardId, worktree, onHide }: { cardId: string; worktree: string; onHide?: () => void }) {
  const { theme } = useBoard();
  const [{ scrollback }] = useSettings();
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const [ended, setEnded] = useState(false);
  const [run, setRun] = useState(0);

  useEffect(() => {
    const el = box.current!;
    const t = new Terminal({
      fontFamily: getComputedStyle(el).getPropertyValue("--mono").trim() || "monospace",
      fontSize: 12,
      cursorBlink: true,
      scrollback: settingsNow().scrollback,
      theme: colours(el),
      // programs pick their own colours, and some are too faint on one of the themes
      minimumContrastRatio: 4.5,
    });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(el);
    fit.fit();
    term.current = t;
    setEnded(false);
    // ctrl+c copies when text is selected (else it interrupts); ctrl+v pastes through the browser
    t.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown" || !e.ctrlKey) return true;
      const key = e.key.toLowerCase();
      if (key === "c" && t.hasSelection()) {
        void navigator.clipboard.writeText(t.getSelection());
        t.clearSelection();
        return false;
      }
      return key !== "v";
    });
    const detach = attach(cardId, worktree, t.cols, t.rows, {
      write: (data) => t.write(data),
      ended: () => setEnded(true),
    });
    const typed = t.onData((data) => void send(cardId, data));
    const sized = t.onResize(({ cols, rows }) => void resize(cardId, cols, rows));
    const watch = new ResizeObserver(() => {
      // a hidden or zero-size panel (far zoom) has nothing to fit
      if (el.offsetWidth && el.offsetHeight) fit.fit();
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      typed.dispose();
      sized.dispose();
      detach();
      t.dispose();
      term.current = null;
    };
  }, [cardId, worktree, run]);

  // follow the app's theme; the page switches its colours in an effect that runs after this one, so read them a frame later
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (term.current && box.current) term.current.options.theme = colours(box.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [theme]);

  useEffect(() => {
    if (term.current) term.current.options.scrollback = scrollback;
  }, [scrollback]);

  const restart = () => void closeTerminal(cardId).then(() => setRun((n) => n + 1));

  return (
    <div className="term-panel">
      <div className="term-bar">
        <Icon name="oi-terminal" size={14} />
        <span>Terminal</span>
        {ended && <span className="muted">ended</span>}
        <span className="spacer" />
        {ended ? (
          <IconButton size={24} label="Start a new shell" icon={RefreshCw} onClick={restart} />
        ) : (
          <IconButton size={24} danger label="End the shell" icon={Trash2} onClick={() => void closeTerminal(cardId).then(() => setEnded(true))} />
        )}
        {onHide && (
          <IconButton size={24} label="Hide the terminal (the shell keeps running)" icon={X} onClick={onHide} />
        )}
      </div>
      <div className="term" ref={box} onClick={() => term.current?.focus()} />
    </div>
  );
}
