/** The bar above the board, from left: logo, board menu, the "need you" strip, then Open repo, Add card, help,
 * theme and Settings. */
import { CircleHelp, Pencil, Plus, Search, Settings, Trash2 } from "lucide-react";
import type { Card, SavedBoards } from "../types";
import type { Theme } from "../ui/theme";
import { Icon } from "../ui/Icon";
import { Button, IconButton, MenuButton, ToggleGroup, type MenuItem } from "../ui/kit";
import { NeedStrip } from "./NeedStrip";
import { Help, TipCallout } from "./Help";
import { THEMES } from "./SettingsDialog";

/** The theme switch: icons only, names in tooltips. */
const TOPBAR_THEMES = THEMES.map((t) => ({ ...t, iconOnly: true }));

/** What the top bar shows and does. `onOpenRepo` is the main action: it lists recent repositories to open as repo groups. */
export type TopBarProps = {
  saved: SavedBoards | null;
  cards: Card[];
  onJump: (id: string) => void;
  /** Shows a repo-group worktree in its group's Changes spot. */
  onFocus: (worktree: string) => void;
  onSwitch: (name: string) => void;
  onNewBoard: () => void;
  onRenameBoard: () => void;
  onDeleteBoard: () => void;
  onOpenRepo: () => void;
  onAddCard: () => void;
  /** Opens the Ctrl+K palette. */
  onPalette: () => void;
  /** The "?" help popover is open; `setHelp` opens or closes it. */
  help: boolean;
  setHelp: (open: boolean) => void;
  /** Opens the full list of keyboard shortcuts. */
  onAllKeys: () => void;
  /** Shows the one-time Ctrl+K tip under the palette button. */
  paletteTip: boolean;
  theme: Theme;
  setTheme: (t: Theme) => void;
  onSettings: () => void;
};

/** The app's top bar. */
export function TopBar(p: TopBarProps) {
  return (
    <header className="topbar">
      <div className="brand">
        <Icon name="logo" />
        Espalier
      </div>
      {p.saved && (
        <MenuButton
          className="select"
          label="Switch board"
          tooltip={false}
          items={[
            ...p.saved.boards.map((b): MenuItem => ({ kind: "item", label: b.name, checked: b.name === p.saved!.current, run: () => p.onSwitch(b.name) })),
            { kind: "sep" },
            { kind: "item", label: "New board", icon: Plus, run: p.onNewBoard },
            { kind: "item", label: "Rename board…", icon: Pencil, run: p.onRenameBoard },
            { kind: "item", label: "Delete board…", icon: Trash2, danger: true, run: p.onDeleteBoard },
          ]}
        >
          {p.saved.current}
          <Icon name="ci-chevron-down" size={14} />
        </MenuButton>
      )}
      <NeedStrip cards={p.cards} onJump={p.onJump} onFocus={p.onFocus} />
      <span className="spacer" />
      <Button variant="primary" onClick={p.onOpenRepo}>
        <Icon name="ci-repo" />
        Open repo
      </Button>
      <Button onClick={p.onAddCard}>
        <Icon name="ci-add" />
        Add card
      </Button>
      <span className="tip-anchor">
        <IconButton label="Open a repo, jump to a card or run a command" shortcut="Ctrl+K" icon={Search} onClick={p.onPalette} />
        {p.paletteTip && (
          <TipCallout id="palette" className="below">
            Press <kbd className="kbd">Ctrl+K</kbd> to open a repo, jump to a card or run any command.
          </TipCallout>
        )}
      </span>
      <Help
        open={p.help}
        onOpenChange={p.setHelp}
        onAllKeys={p.onAllKeys}
        trigger={<IconButton label="Help" shortcut="?" icon={CircleHelp} />}
      />
      <ToggleGroup label="Theme" value={p.theme} onChange={p.setTheme} options={TOPBAR_THEMES} />
      <IconButton label="Settings" icon={Settings} onClick={p.onSettings} />
    </header>
  );
}
