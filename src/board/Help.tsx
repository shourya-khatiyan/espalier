/** Help for beginners: the "?" popover (cards, state dots, status letters, main keys), the guide from the README,
 * and the one-time tip callout. */
import { useState, type ReactElement, type ReactNode } from "react";
import { X } from "lucide-react";
import readme from "../../README.md?raw";
import { Button, Dialog, IconButton, Popover } from "../ui/kit";
import { Icon } from "../ui/Icon";
import { KIND_ICON } from "./needs";
import { Guide } from "./Guide";
import { markTip } from "./prefs";

const CARDS: [keyof typeof KIND_ICON, string, string][] = [
  ["worktrees", "Worktrees", "Every worktree of a repository, with what each agent is doing"],
  ["changes", "Changes", "Stage, commit and push one worktree's files"],
  ["pr", "Pull requests", "Open pull requests, their checks and files"],
  ["terminal", "Terminal", "A shell in the repository's folder"],
  ["graph", "History", "The commit graph"],
  ["diff", "Diff", "One file's changes, pinned as a card"],
];

const STATES: [string, string][] = [
  ["working", "Working: files changed in the last minute"],
  ["done", "Done?: quiet for a while after changes; have a look"],
  ["changes", "Changes: uncommitted files, nothing new happening"],
  ["new", "New: a worktree made since you last looked"],
  ["quiet", "Quiet: nothing to do"],
];

const LETTERS: [string, string][] = [["U", "New file"], ["M", "Modified"], ["D", "Deleted"], ["A", "Added"], ["R", "Renamed"], ["C", "Conflict"]];

const KEYS: [string, string][] = [
  ["Ctrl+K", "Open a repo, jump to a card, run a command"],
  ["Ctrl+Shift+F", "Search changed files"],
  ["Ctrl+Z", "Bring back a closed card"],
  ["?", "This help"],
];

/** The "?" popover on `trigger`; `onAllKeys` opens the full shortcut list. Opened from the `?` key through `open`. */
export function Help({ trigger, open, onOpenChange, onAllKeys }: {
  trigger: ReactElement; open: boolean; onOpenChange: (open: boolean) => void; onAllKeys: () => void;
}) {
  const [guide, setGuide] = useState(false);
  return (
    <>
      <Popover trigger={trigger} open={open} onOpenChange={onOpenChange} className="help">
        <div className="help-body">
          <h3>Cards</h3>
          <ul className="help-list">
            {CARDS.map(([kind, name, what]) => (
              <li key={kind}><Icon name={KIND_ICON[kind]} /><b>{name}</b><span>{what}</span></li>
            ))}
          </ul>
          <h3>Worktree states</h3>
          <ul className="help-list">
            {STATES.map(([state, what]) => (
              <li key={state}><span className={`wt-state ${state}`}><i aria-hidden /></span><span>{what}</span></li>
            ))}
          </ul>
          <h3>File letters</h3>
          <p className="help-letters">
            {LETTERS.map(([l, word]) => <span key={l}><b className={`c-${l}`}>{l}</b> {word}</span>)}
          </p>
          <h3>Keys</h3>
          <ul className="help-list">
            {KEYS.map(([k, what]) => <li key={k}><kbd className="kbd">{k}</kbd><span>{what}</span></li>)}
          </ul>
          <div className="help-foot">
            <Button size="sm" onClick={() => (onOpenChange(false), onAllKeys())}>All shortcuts</Button>
            <Button size="sm" onClick={() => (onOpenChange(false), setGuide(true))}>Read the guide</Button>
          </div>
        </div>
      </Popover>
      {guide && (
        <Dialog title="Espalier guide" open onClose={() => setGuide(false)} size="md">
          <Guide text={readme} />
        </Dialog>
      )}
    </>
  );
}

/** A one-time tip `id`: a short note with a close button; closing it (or doing what it says) marks it seen. */
export function TipCallout({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  return (
    <div className={`tip ${className}`} role="note">
      <span>{children}</span>
      <IconButton size={24} label="Got it" icon={X} onClick={() => markTip(id)} />
    </div>
  );
}
