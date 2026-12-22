/** The empty board: what Espalier is for, a button to open a repository, recent repositories and three steps. */
import { Icon } from "../ui/Icon";
import { Button, Tooltip } from "../ui/kit";
import { baseName } from "./repoGroup";

/** `recent` are repository folders opened before; `onOpen` opens one, `onBrowse` asks for a folder. */
export function Welcome({ recent, onOpen, onBrowse }: { recent: string[]; onOpen: (path: string) => void; onBrowse: () => void }) {
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <Icon name="logo" className="welcome-logo" />
      <h1 id="welcome-title">Watch your agents' work in one place</h1>
      <Button variant="primary" autoFocus onClick={onBrowse}>
        <Icon name="ci-folder-opened" />
        Open a repository
      </Button>
      {recent.length > 0 && (
        <div className="welcome-recent" aria-label="Recent repositories">
          {recent.map((path) => (
            <Tooltip key={path} label={path}>
              <Button size="sm" variant="ghost" onClick={() => onOpen(path)}>
                <Icon name="ci-repo" size={14} />
                {baseName(path)}
              </Button>
            </Tooltip>
          ))}
        </div>
      )}
      <ol className="welcome-steps">
        <li><b>1</b>Open a repo</li>
        <li><b>2</b>Click a worktree to see its changes</li>
        <li><b>3</b>Commit, or let Espalier tell you when an agent is done</li>
      </ol>
      <p className="welcome-keys">
        <kbd className="kbd">Ctrl+K</kbd> open a repo or run a command · <kbd className="kbd">?</kbd> help
      </p>
    </section>
  );
}
