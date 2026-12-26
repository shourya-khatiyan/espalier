/** Shells of cards, kept by card id. A shell runs in the Rust side and outlives its panel and even the
 * window: the Rust side keeps its recent output, and a panel that attaches again replays it. */
import { useSyncExternalStore } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";

/** Kept output joined into one piece, without the questions a terminal answers (cursor position,
 * device status, device attributes). Replaying those would send stale answers to the shell. */
export function withoutQueries(chunks: Uint8Array[]): Uint8Array {
  let text = "";
  // one character per byte, so the bytes come back unchanged
  for (const c of chunks) for (const b of c) text += String.fromCharCode(b);
  text = text.replace(/\x1b\[(?:[56]n|>?c|>?0c)/g, "");
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0));
}

type View = { write: (data: Uint8Array) => void; ended: () => void };

type Session = {
  /** The backend's terminal id, once the shell has started or been found. */
  id: Promise<number>;
  ended: boolean;
  view?: View;
};

const sessions = new Map<string, Session>();

/** The id a card's shell is kept under. A repo group's Changes spot shows different worktrees over time,
 * so it keeps one shell per worktree (`card@worktree`); every other card has one shell. */
export const shellKey = (card: { id: string; spot?: boolean }, folder: string) => (card.spot ? `${card.id}@${folder}` : card.id);

/** True while card `cardId` has a running shell. */
export const isRunning = (cardId: string) => Boolean(sessions.get(cardId) && !sessions.get(cardId)!.ended);

/** Called when a shell starts or ends. */
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((w) => w());
const watch = (w: () => void) => (watchers.add(w), () => void watchers.delete(w));

/** `isRunning`, kept up to date in a component. */
export const useRunning = (cardId: string) => useSyncExternalStore(watch, () => isRunning(cardId));

/** True when the Rust side still runs a shell for the card, also one started before the window was rebuilt. */
export const hasShell = (cardId: string) => invoke<boolean>("term_running", { cardId });

/** Connects a panel to the card's shell. A shell still running in the Rust side (panel shown again,
 * or the window rebuilt) is re-attached and its recent output replayed into `view`; otherwise a new
 * one starts in `worktree`. Returns the call that disconnects the panel (the shell keeps running). */
export function attach(cardId: string, worktree: string, cols: number, rows: number, view: View): () => void {
  const old = sessions.get(cardId);
  const s: Session = old && !old.ended ? old : { id: Promise.resolve(0), ended: false };
  sessions.set(cardId, s);
  changed();
  s.view = view;
  const output = new Channel<ArrayBuffer | number[]>();
  // output that arrives before the replay is held, so the screen stays in order
  let early: Uint8Array[] | null = [];
  output.onmessage = (msg) => {
    const data = new Uint8Array(msg);
    if (early) early.push(data);
    // an empty message means the shell ended
    else if (!data.length) {
      s.ended = true;
      changed();
      s.view?.ended();
    } else if (s.view) s.view.write(data);
    // nobody is showing this terminal: answer "where is the cursor?" so the console does not wait forever
    else if (String.fromCharCode(...data).includes("\x1b[6n")) void send(cardId, "\x1b[1;1R");
  };
  // one call: re-attaches a running shell (the panel shown again, or the window rebuilt) or starts one
  const opened = invoke<{ id: number; replay: number[] }>("term_open", { cardId, worktree, cols, rows, output });
  s.id = opened.then(({ id, replay }) => {
    if (replay.length) view.write(withoutQueries([Uint8Array.from(replay)]));
    const held = early ?? [];
    early = null;
    held.forEach((data) => output.onmessage(data.buffer as ArrayBuffer));
    return id;
  });
  s.id.then(() => resize(cardId, cols, rows), (e) => {
    s.ended = true;
    changed();
    s.view?.write(new TextEncoder().encode(`\r\n${String(e?.message ?? e)}\r\n`));
    s.view?.ended();
  });
  return () => {
    if (s.view === view) s.view = undefined;
  };
}

/** Sends typed or pasted text to the card's shell. */
export async function send(cardId: string, data: string) {
  const s = sessions.get(cardId);
  if (s && !s.ended) await invoke("term_write", { id: await s.id, data });
}

/** Tells the card's shell its terminal size. */
export async function resize(cardId: string, cols: number, rows: number) {
  const s = sessions.get(cardId);
  if (s && !s.ended) await invoke("term_resize", { id: await s.id, cols, rows }).catch(() => {});
}

/** Ends the card's shell, and a Changes spot's per-worktree shells, also ones started before the window
 * was rebuilt. */
export async function closeTerminal(cardId: string) {
  const keys = [...sessions.keys()].filter((k) => k === cardId || k.startsWith(`${cardId}@`));
  for (const k of keys) {
    const s = sessions.get(k)!;
    sessions.delete(k);
    s.ended = true;
    changed();
    // a shell still starting is ended once it has started
    await s.id.catch(() => 0);
  }
  await invoke("term_close", { cardId });
}
