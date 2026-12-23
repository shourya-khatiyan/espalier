# Espalier

![Three projects on one Espalier canvas: storefront, mobile-app and payments-api. Each shows its worktrees with their agents' status, the files one agent changed, open pull requests and an AI agent running in a terminal. A history card and a diff card sit beside them.](design/app.webp)

A light Windows desktop app for watching many git worktrees at once. Each repository view is a card on one canvas: put a Changes card for every worktree your AI agents use side by side, open diffs next to them, and keep a graph or the pull request list in view.

Built with [Tauri](https://tauri.app/). It runs your installed `git` and `gh`, so it behaves like your terminal and stores no tokens.

## Repo groups

**Open repo** (top bar, Ctrl+K, the tray, dropping a folder on the window, or `espalier <folder>`) opens a repository as one group: Worktrees top left, one Changes spot in the middle, Pull requests top right and a Terminal in the repository's folder along the bottom. If the repository already has a group, Espalier jumps to it instead (on the current board first).

- The cards sit in fixed slots. Resize the group and they reflow; each slot has a minimum size. Close a slot's card if you do not need it; **Reset layout** in the group menu brings the full set back.
- Click a worktree row to show its changes in the Changes spot. With nothing picked, the spot shows the worktree that most needs you, else the main folder. **Pin** (📌) copies the shown worktree out as its own Changes card beside the group.
- Each row shows the worktree's state: **working** (blue, files changed in the last minute), **done?** (orange, quiet for the idle time after changes), **changes** (amber), **new** (green ring, made since you last looked) or **quiet** (grey), and its changed-file count. The group header counts the ones that need you (done? plus new).
- A worktree stops needing you only when you interact with it: click its row, or click or type in its changes.
- A group you made by hand with a Worktrees card in it offers **Make this a repo group**; Ctrl+Z undoes the change.
- If a repo group's folder is gone, the group says so and offers **Locate…** or **Remove group**.

## Cards

| Card | What it does |
|---|---|
| Changes | Changed files of one worktree, in the style of VS Code's Source Control view. Stage, unstage and discard per file (buttons on each row, right-click menu, or keys), with undo for discards. Commit, commit and push, commit and sync, amend, undo last commit. When nothing is left to commit, the Commit button becomes **Sync Changes** (pull, then push) or **Publish Branch** for a branch with no upstream. Fetch, pull, push, sync, stashes, branches and tags from the ⋯ menu. List or folder tree, sort, line counts, and earlier commit messages with Up/Down. A blue dot marks files changed since you last looked. |
| Terminal | The terminal button in a Changes card opens a shell in that worktree, inside the card: Git Bash if Git for Windows has it, else PowerShell, else Command Prompt. The shell keeps running while the panel is hidden or the card is off screen; closing the card or the app ends it. Ctrl+C copies selected text (otherwise it interrupts), Ctrl+V pastes. |
| History | Coloured graph of all branches or one branch. Click a commit to see only the files it changed; click a file for its diff. **Compare** shows two branches side by side. |
| Pull requests | Open and closed pull requests in the GitHub style: labels, checks, review state, author and review filters. Open one to see its commits, its changed files as a folder tree (click a file for its diff), and whether it merges: a trial merge with the latest base lists conflicting files, and **See conflict** shows the file with its conflict markers, side by side or inline. Approve and merge on GitHub. |
| Worktrees | One row per worktree with changed, ahead and behind counts, last change and a **done?** badge. Click a row to open its Changes card. New worktree, switch branch, copy path, reveal in Explorer. |
| Diff | A pinned diff (from **Pin as card** on any floating diff). Side by side or inline; stage, unstage or discard one block at a time. |

Clicking a file anywhere opens a floating diff over the canvas; pin it when you want to keep it.

## Canvas

- **Zoom** 20% to 200% with Ctrl+scroll, a trackpad pinch, or the zoom bar. Below 30% each card fades into a big icon with a dot when it needs you (amber: changes, green: done?).
- **Groups** hold cards together and lay them out themselves. Drag a card onto a group to add it, drag it out to free it, drag inside to reorder. Collapse a group to its header. **Group by repo** in the board menu groups every loose card.
- **Select** several cards with Shift+click or Shift+drag, then group or close them.
- **Alignment guides** show while you drag a card; it snaps to the edge or centre you line it up with.
- **Minimap** in the corner; click to jump.
- **Boards** are named layouts, saved automatically. **Tidy** lines cards and groups up.

## Agents, the tray and login start

Espalier watches every worktree of every repo group on every board, even while its window is closed. When files stop changing for a while (5 minutes by default), the worktree turns **done?** and you get one notification, "‹worktree› looks done", with **Show changes** (opens Espalier on that worktree) and **Later**. Loose Changes and Worktrees cards keep the in-window **done?** badge while the window is open. Remotes are fetched in the background every 15 minutes.

- **Tray:** closing the window keeps Espalier running in the tray (the first time, a note says so). The tray icon is grey when all is quiet, has a blue dot while an agent works and turns orange when something needs you; the taskbar shows the "need you" count. Left-click opens the window; right-click lists each repo's worktrees with their state, **Open Espalier**, **Open repo…**, **Pause alerts for 1 hour**, **Start when I log in** and **Quit Espalier**.
- **Hotkey:** Ctrl+Alt+Shift+E shows the window from anywhere. Change it in Settings; if another app holds the key, Settings says so and lets you pick another.
- **Start when I log in** (off by default) starts Espalier in the tray, so alerts work before you open it.

## Keys

| Key | Does |
|---|---|
| Ctrl+K | Palette: jump to a card, fetch or pull a worktree, switch board, run a command (type `>` for commands only) |
| Ctrl+Shift+F | Search changed file names in every worktree on the board |
| ? | Help: the cards, state colours, file letters and main keys |
| Ctrl+= / Ctrl+− / Ctrl+0 | Zoom in, out, back to 100% |
| Shift+1 | Fit all cards |
| M | Show or hide the minimap |
| Ctrl+Enter | Commit (in a Changes card) |
| Enter / Space / Delete | Open diff / stage or unstage / discard the selected files |
| Ctrl+A, Ctrl+click, Shift+click | Select files |
| Esc | Close the open panel or menu |

## Settings

The gear in the top bar: theme (system, dark, light), line counts, new cards as a tree, always show file buttons, ask before closing a card, the editor command for **Open in editor**, keep running in the tray when closed, start when I log in, the hotkey (press **Change…**, then the new keys), pause or resume done alerts, the **done?** quiet time (off, 2, 5, 10 or 15 minutes) and background fetch (off, 5, 15 or 30 minutes).

The first time you open Espalier, an empty board shows a welcome with **Open a repository** and your recent repositories, and two one-time tips point out Ctrl+K and clicking a worktree.

## Safety rules

- Discard asks first, saves a copy of each file, and offers Undo. Undo refuses if the file changed again.
- Discard and block staging check that the file is still what you saw. If an agent changed it meanwhile, nothing happens and the card refreshes.
- Never forces: no force push, no forced checkout, pull is fast-forward only.
- Background reads use `--no-optional-locks`, so agents are not blocked by the index lock.
- Background reads turn off fsmonitor, external diff and textconv programs.
- File names, commit messages and pull request text are shown as plain text.

**Trust limit:** git still runs hooks and filter programs configured inside a repository when you commit, stage or switch. Like any git client, only open repositories you trust.

## Requirements

- Windows 10 or 11 with WebView2 (built in on Windows 11).
- `git` 2.29 or later on PATH.
- For the pull request card: the [GitHub CLI](https://cli.github.com/), signed in with `gh auth login`. The remote must be called `origin`.

## Build

```powershell
npm install
npm run tauri build -- --no-bundle
```

The Rust build needs a few GB of temporary space. If drive C: is short, point the temp folder at another drive first:

```powershell
$env:TEMP = "F:\tmp"; $env:TMP = "F:\tmp"
```

The app is `src-tauri\target\release\espalier.exe`. Add that folder to your PATH to use the command line:

```powershell
espalier F:\path\to\repo
```

This opens a Changes card for that folder, or adds one to the running window.

## Develop

```powershell
npm run tauri dev
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

## Code signing policy

Signing is being set up, so today's installer is not signed yet. Once the project is accepted: free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- **What gets signed:** only installers that [GitHub Actions](.github/workflows/build.yml) builds from a version tag in this repository.
- **Authors, reviewers and approvers:** [shourya khatiyan](https://github.com/shourya-khatiyan). Changes from anyone else are reviewed before they are merged, and every release is approved by hand.
- **Privacy:** Espalier has no accounts, no tracking and no server of its own. It reaches the network itself only through your own `git` and `gh`, to the remotes of repositories you open: when you ask it to, while a pull request card is open, and for the background fetch, which you can turn off in Settings. Links open in your browser when you click them, and programs you run in a terminal card use the network as they always do.
- **Uninstall:** Windows Settings > Apps > Installed apps (Windows 11) or Apps & features (Windows 10) > espalier.

## Where things are stored

- Boards, discard backups and `prefs.json` (tray, login start, hotkey, alert pause, done? time, seen tips): `%APPDATA%\dev.espalier.app\`.
- Other settings, recent repositories, commit message drafts and history, and the minimap choice: the app's local storage.
- Pull request diffs fetch into `refs/espalier/pr/<number>/` in your repository. Delete them with `git for-each-ref --format="delete %(refname)" refs/espalier | git update-ref --stdin`.

## Made by

[shourya khatiyan](https://github.com/shourya-khatiyan)

## Licence

MIT
