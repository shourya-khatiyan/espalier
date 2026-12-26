//! The commands the interface may call. Each runs off the UI thread.

use crate::error::AppError;
use crate::git::diff::{self, FileDiff, Side};
use crate::git::discard::{self, DiscardFile};
use crate::git::stash::{self, Stash};
use crate::git::{index, remote};
use crate::git::log::{self, Commit, Compare};
use crate::git::status::FileEntry;
use crate::github::{self, CheckRun, Pr, PrCommit, PrFiles, PrFilter, PrState};
use crate::git::repo::{self, Branch, RepoInfo, WorktreeSummary};
use crate::git::status::{self, RepoStatus};
use crate::prefs::Prefs;
use crate::tracker::{Tracker, WtView};
use crate::watch::Watchers;
use std::path::Path;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

/// Runs a git or gh call on a thread meant for waiting, so slow calls never hold up the others.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> T {
    tauri::async_runtime::spawn_blocking(work).await.expect("command panicked")
}

/// Describes the repository containing `path`.
#[tauri::command]
pub async fn open_repo(path: String) -> Result<RepoInfo, AppError> {
    blocking(move || {
        repo::open_repo(Path::new(&path))
    })
    .await
}

/// Repositories in a folder and its direct children.
#[tauri::command]
pub async fn scan_folder(path: String) -> Vec<RepoInfo> {
    blocking(move || {
        repo::scan_folder(Path::new(&path))
    })
    .await
}

/// Changed files of a worktree.
#[tauri::command]
pub async fn repo_status(worktree: String) -> Result<RepoStatus, AppError> {
    blocking(move || {
        status::status(Path::new(&worktree))
    })
    .await
}

/// Both versions of one file.
#[tauri::command]
pub async fn file_diff(worktree: String, path: String, side: Side) -> Result<FileDiff, AppError> {
    blocking(move || {
        diff::file_diff(Path::new(&worktree), &path, side)
    })
    .await
}

/// What changed in a watched worktree.
#[derive(Serialize, Clone)]
struct Changed {
    worktree: String,
    /// Branches, tags or HEAD moved.
    refs: bool,
}

/// Emits `repo-changed` whenever a worktree's files or git state change.
#[tauri::command(async)]
pub fn watch(app: AppHandle, watchers: State<Watchers>, worktree: String) -> Result<(), AppError> {
    let name = worktree.clone();
    watchers.add(&worktree, move |refs| {
        let _ = app.emit("repo-changed", Changed { worktree: name.clone(), refs });
    })
}

/// Releases one watch of a worktree.
#[tauri::command(async)]
pub fn unwatch(watchers: State<Watchers>, worktree: String) {
    watchers.remove(&worktree);
}

/// Stages whole files; an empty list stages everything.
#[tauri::command]
pub async fn stage(worktree: String, paths: Vec<String>) -> Result<(), AppError> {
    blocking(move || {
        index::stage(Path::new(&worktree), &paths)
    })
    .await
}

/// Unstages whole files.
#[tauri::command]
pub async fn unstage(worktree: String, paths: Vec<String>) -> Result<(), AppError> {
    blocking(move || {
        index::unstage(Path::new(&worktree), &paths)
    })
    .await
}

/// Stages one block of a file.
#[tauri::command]
pub async fn stage_hunk(worktree: String, path: String, hunk_id: String) -> Result<(), AppError> {
    blocking(move || {
        index::stage_hunk(Path::new(&worktree), &path, &hunk_id)
    })
    .await
}

/// Unstages one block of a file.
#[tauri::command]
pub async fn unstage_hunk(worktree: String, path: String, hunk_id: String) -> Result<(), AppError> {
    blocking(move || {
        index::unstage_hunk(Path::new(&worktree), &path, &hunk_id)
    })
    .await
}

/// Commits the index.
#[tauri::command]
pub async fn commit(worktree: String, message: String, amend: bool) -> Result<String, AppError> {
    blocking(move || {
        index::commit(Path::new(&worktree), &message, amend)
    })
    .await
}

/// Whether the current commit is already on a remote. When git cannot tell, it says yes, so the user is warned.
#[tauri::command]
pub async fn head_is_pushed(worktree: String) -> bool {
    blocking(move || {
        index::head_is_pushed(Path::new(&worktree)).unwrap_or(true)
    })
    .await
}

/// Fetches all remotes.
#[tauri::command]
pub async fn fetch(worktree: String) -> Result<String, AppError> {
    blocking(move || {
        remote::fetch(Path::new(&worktree))
    })
    .await
}

/// Fast-forward pull.
#[tauri::command]
pub async fn pull(worktree: String) -> Result<String, AppError> {
    blocking(move || {
        remote::pull(Path::new(&worktree))
    })
    .await
}

/// Pushes the current branch.
#[tauri::command]
pub async fn push(worktree: String) -> Result<String, AppError> {
    blocking(move || {
        remote::push(Path::new(&worktree))
    })
    .await
}

/// Folder that holds discard backups.
pub(crate) fn backups(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app.path().app_data_dir().map_err(|e| AppError::Refused(e.to_string()))?;
    Ok(dir.join("backups"))
}

/// Discards changes after saving a backup; returns the backup id.
#[tauri::command]
pub async fn discard(app: AppHandle, worktree: String, files: Vec<DiscardFile>) -> Result<String, AppError> {
    blocking(move || {
        discard::discard(Path::new(&worktree), &files, &backups(&app)?)
    })
    .await
}

/// Throws away one unstaged block of a file, keeping a copy for undo. Returns the backup id.
#[tauri::command]
pub async fn discard_hunk(app: AppHandle, worktree: String, path: String, hunk_id: String) -> Result<String, AppError> {
    blocking(move || discard::discard_hunk(Path::new(&worktree), &path, &hunk_id, &backups(&app)?)).await
}

/// Puts back the files of a discard.
#[tauri::command]
pub async fn undo_discard(app: AppHandle, id: String) -> Result<(), AppError> {
    blocking(move || {
        discard::undo_discard(&backups(&app)?, &id)
    })
    .await
}

/// Lists stashes.
#[tauri::command]
pub async fn stash_list(worktree: String) -> Result<Vec<Stash>, AppError> {
    blocking(move || {
        stash::list(Path::new(&worktree))
    })
    .await
}

/// Saves local changes as a stash.
#[tauri::command]
pub async fn stash_push(worktree: String, message: String, include_untracked: bool) -> Result<String, AppError> {
    blocking(move || {
        stash::push(Path::new(&worktree), &message, include_untracked)
    })
    .await
}

/// Applies a stash and keeps it.
#[tauri::command]
pub async fn stash_apply(worktree: String, oid: String) -> Result<String, AppError> {
    blocking(move || {
        stash::apply(Path::new(&worktree), &oid)
    })
    .await
}

/// Applies and removes a stash.
#[tauri::command]
pub async fn stash_pop(worktree: String, index: u32, oid: String) -> Result<String, AppError> {
    blocking(move || {
        stash::pop(Path::new(&worktree), index, &oid)
    })
    .await
}

/// Removes a stash.
#[tauri::command]
pub async fn stash_drop(worktree: String, index: u32, oid: String) -> Result<String, AppError> {
    blocking(move || {
        stash::drop(Path::new(&worktree), index, &oid)
    })
    .await
}

/// Local branches and where each is checked out.
#[tauri::command]
pub async fn branches(repo: String) -> Result<Vec<Branch>, AppError> {
    blocking(move || {
        repo::branches(Path::new(&repo))
    })
    .await
}

/// Adds a worktree, optionally creating its branch from `create_from`.
#[tauri::command]
pub async fn create_worktree(repo: String, path: String, branch: String, create_from: Option<String>) -> Result<(), AppError> {
    blocking(move || {
        repo::create_worktree(Path::new(&repo), Path::new(&path), &branch, create_from.as_deref())
    })
    .await
}

/// Removes a linked worktree, keeping its branch; refuses the main folder and unsaved changes.
#[tauri::command]
pub async fn remove_worktree(repo: String, path: String) -> Result<(), AppError> {
    blocking(move || repo::remove_worktree(Path::new(&repo), Path::new(&path))).await
}

/// Switches a worktree to another branch.
#[tauri::command]
pub async fn switch_branch(worktree: String, branch: String) -> Result<(), AppError> {
    blocking(move || {
        repo::switch_branch(Path::new(&worktree), &branch)
    })
    .await
}

/// One summary per worktree of a repository.
#[tauri::command]
pub async fn worktree_summaries(repo: String) -> Result<Vec<WorktreeSummary>, AppError> {
    blocking(move || {
        repo::summaries(Path::new(&repo))
    })
    .await
}

/// A page of commits for the graph.
#[tauri::command]
pub async fn commits(repo: String, branch: Option<String>, skip: u32, limit: u32) -> Result<Vec<Commit>, AppError> {
    blocking(move || {
        log::commits(Path::new(&repo), branch.as_deref(), skip, limit.min(1000))
    })
    .await
}

/// Downloads new commits and drops deleted remote branches.
#[tauri::command]
pub async fn fetch_prune(worktree: String) -> Result<String, AppError> {
    blocking(move || remote::fetch_prune(Path::new(&worktree))).await
}

/// Replays local commits on the upstream; undone on failure.
#[tauri::command]
pub async fn pull_rebase(worktree: String) -> Result<String, AppError> {
    blocking(move || remote::pull_rebase(Path::new(&worktree))).await
}

/// Pulls with rebase, then pushes.
#[tauri::command]
pub async fn sync(worktree: String) -> Result<String, AppError> {
    blocking(move || remote::sync(Path::new(&worktree))).await
}

/// Undoes the last unpushed commit and keeps its changes staged.
#[tauri::command]
pub async fn undo_last_commit(worktree: String) -> Result<(), AppError> {
    blocking(move || index::undo_last_commit(Path::new(&worktree))).await
}

/// Stashes only the staged changes.
#[tauri::command]
pub async fn stash_staged(worktree: String, message: String) -> Result<String, AppError> {
    blocking(move || stash::push_staged(Path::new(&worktree), &message)).await
}

/// Makes a branch at the current commit, switching to it if asked.
#[tauri::command]
pub async fn create_branch(worktree: String, name: String, switch_to: bool) -> Result<(), AppError> {
    blocking(move || repo::create_branch(Path::new(&worktree), &name, switch_to)).await
}

/// Adds one file to the worktree's .gitignore.
#[tauri::command]
pub async fn add_to_gitignore(worktree: String, path: String) -> Result<(), AppError> {
    blocking(move || repo::add_to_gitignore(Path::new(&worktree), &path)).await
}

/// Files one commit changed, with line counts.
#[tauri::command]
pub async fn commit_files(repo: String, oid: String) -> Result<Vec<FileEntry>, AppError> {
    blocking(move || log::commit_files(Path::new(&repo), &oid)).await
}

/// Both versions of one file in a commit.
#[tauri::command]
pub async fn commit_file_diff(repo: String, oid: String, path: String, orig_path: Option<String>) -> Result<FileDiff, AppError> {
    blocking(move || {
        repo::check_in_repo(Path::new(&repo), &path)?;
        if let Some(orig) = &orig_path {
            repo::check_in_repo(Path::new(&repo), orig)?;
        }
        log::commit_file_diff(Path::new(&repo), &oid, &path, orig_path.as_deref())
    })
    .await
}

/// Commits and files that differ between two branches.
#[tauri::command]
pub async fn compare(repo: String, base: String, head: String) -> Result<Compare, AppError> {
    blocking(move || log::compare(Path::new(&repo), &base, &head)).await
}

/// Open pull requests through the GitHub CLI.
#[tauri::command]
pub async fn list_prs(repo: String, filter: PrFilter, branch: Option<String>, state: PrState) -> Result<Vec<Pr>, AppError> {
    blocking(move || {
        github::list_prs(Path::new(&repo), filter, branch.as_deref(), state)
    })
    .await
}

/// Commits of one pull request.
#[tauri::command]
pub async fn pr_commits(repo: String, number: u32) -> Result<Vec<PrCommit>, AppError> {
    blocking(move || github::pr_commits(Path::new(&repo), number)).await
}

/// Deletes the refs fetched for one pull request.
#[tauri::command]
pub async fn drop_pr_refs(repo: String, number: u32) -> Result<(), AppError> {
    blocking(move || github::drop_pr_refs(Path::new(&repo), number)).await
}

/// Fetches a pull request and lists its files.
#[tauri::command]
pub async fn pr_files(repo: String, number: u32, base: String) -> Result<PrFiles, AppError> {
    blocking(move || {
        github::pr_files(Path::new(&repo), number, &base)
    })
    .await
}

/// One file of a pull request, between the two commits `pr_files` returned.
#[tauri::command]
pub async fn pr_file_diff(repo: String, base: String, head: String, path: String) -> Result<FileDiff, AppError> {
    blocking(move || {
        let is_oid = |s: &str| matches!(s.len(), 40 | 64) && s.bytes().all(|b| b.is_ascii_hexdigit());
        if !is_oid(&base) || !is_oid(&head) {
            return Err(AppError::Refused("expected commit ids".into()));
        }
        repo::check_in_repo(Path::new(&repo), &path)?;
        github::diff_between(Path::new(&repo), &base, &head, &path)
    })
    .await
}

/// Check runs of one pull request.
#[tauri::command]
pub async fn pr_checks(repo: String, number: u32) -> Result<Vec<CheckRun>, AppError> {
    blocking(move || github::pr_checks(Path::new(&repo), number)).await
}

/// Folder that holds boards and backups.
fn data_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    app.path().app_data_dir().map_err(|e| AppError::Refused(e.to_string()))
}

/// The saved boards, or null when there are none yet.
#[tauri::command]
pub async fn load_boards(app: AppHandle) -> Result<serde_json::Value, AppError> {
    blocking(move || {
        crate::store::load_boards(&data_dir(&app)?)
    })
    .await
}

/// Saves all boards. The page saves one at a time, so the tracker always gets the newest groups last.
#[tauri::command]
pub async fn save_boards(app: AppHandle, boards: serde_json::Value) -> Result<(), AppError> {
    blocking(move || {
        crate::store::save_boards(&data_dir(&app)?, &boards)?;
        app.state::<Tracker>().set_groups(&boards);
        // listing runs git for every repository, which a save (and closing the window) should not wait for
        std::thread::spawn(move || app.state::<Tracker>().relist());
        Ok(())
    })
    .await
}

/// Every repo-group worktree with its state.
#[tauri::command]
pub fn tracker_views(tracker: State<Tracker>) -> Vec<WtView> {
    tracker.views(std::time::Instant::now())
}

/// The user interacted with a worktree, so it no longer needs them.
#[tauri::command]
pub fn tracker_seen(tracker: State<Tracker>, worktree: String) {
    tracker.seen(&worktree);
}

/// The saved settings.
#[tauri::command]
pub fn get_prefs(prefs: State<Mutex<Prefs>>) -> Prefs {
    prefs.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Changes some settings, saves them and returns them all. A hotkey that cannot be taken is refused
/// with the message to show, and the old key stays.
#[tauri::command(async)]
pub fn set_prefs(app: AppHandle, patch: serde_json::Value) -> Result<Prefs, AppError> {
    apply_prefs(&app, &patch)
}

/// Applies a settings change and what it controls: the hotkey, login start, idle time and the tray.
pub(crate) fn apply_prefs(app: &AppHandle, patch: &serde_json::Value) -> Result<Prefs, AppError> {
    let state = app.state::<Mutex<Prefs>>();
    // hotkey and login changes wait for the main thread, which reads prefs for the tray: make them before locking
    let current = state.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let next = current.merged(patch);
    if next.hotkey != current.hotkey {
        if let Err(message) = crate::shortcut::register(app, &next.hotkey) {
            let _ = crate::shortcut::register(app, &current.hotkey);
            return Err(AppError::Refused(message));
        }
        *app.state::<HotkeyError>().0.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
    if next.start_at_login != current.start_at_login {
        use tauri_plugin_autostart::ManagerExt;
        let login = app.autolaunch();
        if next.start_at_login { login.enable() } else { login.disable() }.map_err(|e| AppError::Refused(e.to_string()))?;
    }
    let mut current = state.lock().unwrap_or_else(|e| e.into_inner());
    *current = crate::prefs::set(&data_dir(app)?, &current, patch)?;
    app.state::<Tracker>().set_quiet(std::time::Duration::from_secs(u64::from(current.idle_minutes) * 60));
    let saved = current.clone();
    drop(current);
    crate::tray::refresh_now(app);
    Ok(saved)
}

/// Why the saved hotkey could not be taken at start, if it could not.
#[derive(Default)]
pub struct HotkeyError(pub Mutex<Option<String>>);

/// The message to show when the saved hotkey is in use, or nothing when it works.
#[tauri::command]
pub fn hotkey_error(error: State<HotkeyError>) -> Option<String> {
    error.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Events the tray or a second launch sent while the window was being rebuilt; the page calls this
/// once it listens, and handles each as if it had just arrived.
#[tauri::command]
pub fn take_pending_events() -> Vec<(String, serde_json::Value)> {
    crate::take_pending()
}

/// Finishes a close once the page has saved: hides the window to the tray and remembers the tray note was seen,
/// or quits when "close to tray" is off. Does nothing when the window was shown again meanwhile.
#[tauri::command(async)]
pub fn hide_window(app: AppHandle) -> Result<(), AppError> {
    if !crate::take_close() {
        return Ok(());
    }
    let prefs = get_prefs(app.state());
    if !prefs.close_to_tray {
        app.exit(0);
        return Ok(());
    }
    let mut tips = prefs.tips_seen;
    if !tips.iter().any(|t| t == "tray") {
        tips.push("tray".into());
        apply_prefs(&app, &serde_json::json!({ "tips_seen": tips }))?;
    }
    crate::hide_main(&app);
    Ok(())
}

/// Editor command templates found on this computer.
#[tauri::command]
pub async fn detect_editors() -> Vec<String> {
    blocking(move || {
        crate::editor::detect_editors()
    })
    .await
}

/// Opens a file of a worktree, or the worktree folder when `path` is empty.
#[tauri::command]
pub async fn open_in_editor(worktree: String, path: String, template: String) -> Result<(), AppError> {
    blocking(move || {
        crate::editor::open_in_editor(Path::new(&worktree), &path, &template)
    })
    .await
}

/// A folder given on the command line, waiting for the interface to pick it up.
#[derive(Default)]
pub struct OpenRequest(pub Mutex<Option<String>>);

/// Returns, once, the folder Espalier was started with.
#[tauri::command]
pub fn take_open_request(request: State<OpenRequest>) -> Option<String> {
    request.0.lock().unwrap_or_else(|e| e.into_inner()).take()
}

/// A repository and the worktree that contains a folder.
#[derive(Serialize)]
pub struct ResolvedFolder {
    pub repo: RepoInfo,
    pub worktree: String,
}

/// Finds the repository and worktree for any folder inside one.
#[tauri::command]
pub async fn resolve_folder(path: String) -> Result<ResolvedFolder, AppError> {
    blocking(move || {
        let folder = Path::new(&path);
        if !folder.is_dir() {
            return Err(AppError::Refused(format!("Not a folder: {path}")));
        }
        let top = crate::git::exec::run_git(folder, crate::git::exec::Mode::Read, &["rev-parse", "--show-toplevel"], None)?;
        let worktree = String::from_utf8_lossy(&top).trim().to_string();
        Ok(ResolvedFolder { repo: repo::open_repo(folder)?, worktree })
    })
    .await
}
