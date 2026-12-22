/** The full list of keyboard shortcuts, opened from Help's "All shortcuts" and the palette. */
import { Dialog } from "../ui/kit";

const KEYS: [string, [string, string][]][] = [
  ["Board", [
    ["Ctrl+K", "Command palette: jump to a card, run a command"],
    ["Ctrl+Shift+F", "Search changed files in every worktree"],
    ["?", "Help: cards, state colours, file letters"],
    ["Shift+click, Shift+drag", "Select several cards"],
    ["Esc", "Close the open panel or menu"],
  ]],
  ["Zoom", [
    ["Ctrl+scroll, pinch", "Zoom around the pointer"],
    ["Ctrl+=  /  Ctrl+−", "Zoom in or out"],
    ["Ctrl+0", "Back to 100%"],
    ["Shift+1", "Fit all cards"],
    ["M", "Show or hide the minimap"],
  ]],
  ["Changes card", [
    ["Ctrl+Enter", "Commit"],
    ["Up / Down in the message", "Earlier messages"],
    ["Enter", "Open the file's diff"],
    ["Space", "Stage or unstage"],
    ["Delete", "Discard changes"],
    ["Ctrl+A", "Select every file in the section"],
    ["Ctrl+click, Shift+click", "Select several files"],
  ]],
  ["Diff panel", [
    ["]  /  [", "Next or previous file"],
    ["Esc", "Close the diff"],
  ]],
];

export function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" open onClose={onClose}>
      <div className="settings">
        {KEYS.map(([section, rows]) => (
          <div key={section}>
            <div className="set-h">{section}</div>
            {rows.map(([keys, what]) => (
              <div key={keys} className="set-row">
                <span>{what}</span>
                <kbd className="kbd">{keys}</kbd>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Dialog>
  );
}
