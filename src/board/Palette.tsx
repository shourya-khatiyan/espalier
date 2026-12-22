/** The Ctrl+K palette: type to find a card, worktree action, command or board; Enter runs it. */
import { useMemo, useState, type KeyboardEvent } from "react";
import { Dialog } from "../ui/kit";
import { Icon } from "../ui/Icon";
import { rankPalette, type PaletteItem } from "./paletteRank";

/** `initial` fills the search box, e.g. "Open repo" to list recent repositories. */
export function Palette({ items, initial = "", onClose }: { items: PaletteItem[]; initial?: string; onClose: () => void }) {
  const [query, setQuery] = useState(initial);
  const [at, setAt] = useState(0);
  const shown = useMemo(() => rankPalette(query, items), [query, items]);
  const pick = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setAt((i) => (shown.length ? (i + step + shown.length) % shown.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(shown[at]);
    }
  };
  return (
    <Dialog title="Command palette" open onClose={onClose} bare className="palette">
      <div className="q">
        <Icon name="ci-search" />
        <input
          autoFocus
          aria-label="Search cards, worktrees and commands"
          aria-controls="palette-list"
          aria-activedescendant={shown[at] ? `pal-${shown[at].id}` : undefined}
          placeholder="Jump to a card, or type > for commands"
          value={query}
          onChange={(e) => (setQuery(e.target.value), setAt(0))}
          onKeyDown={onKey}
        />
      </div>
      <div className="list" id="palette-list" role="listbox">
        {shown.length === 0 && <p className="muted pad">Nothing matches.</p>}
        {shown.map((item, i) => (
          <div key={item.id}>
            {(i === 0 || shown[i - 1].group !== item.group) && <div className="grp">{item.group}</div>}
            <div
              id={`pal-${item.id}`}
              role="option"
              aria-selected={i === at}
              className={`it${i === at ? " on" : ""}`}
              onClick={() => pick(item)}
            >
              <Icon name={item.icon} />
              <span className="ellipsis">
                {item.label}
                {item.detail && <small>{item.detail}</small>}
              </span>
            </div>
          </div>
        ))}
      </div>
      <div className="foot2">
        <span><kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> move</span>
        <span><kbd className="kbd">Enter</kbd> run</span>
        <span><kbd className="kbd">&gt;</kbd> commands only</span>
        <span><kbd className="kbd">Esc</kbd> close</span>
      </div>
    </Dialog>
  );
}
