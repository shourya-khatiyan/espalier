//! Espalier backend: runs git and gh and serves the results to the interface.

use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

pub mod commands;
pub mod editor;
pub mod error;
pub mod git;
pub mod github;
pub mod platform;
pub mod prefs;
pub mod shortcut;
pub mod store;
pub mod terminal;
pub mod tracker;
pub mod tray;
pub mod watch;
#[cfg(test)]
mod testutil;

/// Place, size and maximized state of the main window while it is gone.
static GEOMETRY: Mutex<Option<(PhysicalPosition<i32>, PhysicalSize<u32>, bool)>> = Mutex::new(None);

/// Events for the front end held while the window is being rebuilt, and whether they are being held.
static PENDING: Mutex<(bool, Vec<(String, serde_json::Value)>)> = Mutex::new((false, Vec::new()));

/// How long a rebuilt page has to collect held events before they are sent anyway.
const PENDING_WAIT: std::time::Duration = std::time::Duration::from_secs(8);

/// The close the page is answering (a number per close), or 0 when none is.
static CLOSING: AtomicU64 = AtomicU64::new(0);

/// How long the page has to save its last edits before the window closes without it. Longer than the
/// 2.5 s the first close shows its note.
const CLOSE_WAIT: std::time::Duration = std::time::Duration::from_secs(5);

/// Asks the page to save its last edits and then call `hide_window`; with `note` it first says that Espalier
/// stays in the tray. A page that does not answer is closed anyway.
fn request_close(app: &AppHandle, note: bool) {
    static CLOSES: AtomicU64 = AtomicU64::new(1);
    let this = CLOSES.fetch_add(1, Ordering::SeqCst);
    if CLOSING.compare_exchange(0, this, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        return;
    }
    let _ = app.emit("close-requested", note);
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(CLOSE_WAIT);
        if CLOSING.load(Ordering::SeqCst) == this {
            let _ = commands::hide_window(app);
        }
    });
}

/// Ends the close being answered. False when there is none: the window was closed already, or shown again meanwhile.
pub(crate) fn take_close() -> bool {
    CLOSING.swap(0, Ordering::SeqCst) != 0
}

/// Closes the main window to the tray. The web view is destroyed to free its memory; shells,
/// watching and the tracker keep running in Rust, and `show_main` builds the window again.
pub fn hide_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        // a minimized window reports an off-screen place and a zero size, so keep the last good one
        if let (Ok(false), Ok(place), Ok(size), Ok(max)) = (window.is_minimized(), window.outer_position(), window.inner_size(), window.is_maximized()) {
            *GEOMETRY.lock().unwrap_or_else(|e| e.into_inner()) = Some((place, size, max));
        }
        // the rebuilt page asks again for what it watches
        app.state::<watch::Watchers>().clear();
        let _ = window.destroy();
    }
}

/// Brings the main window back: shown and focused, built again first when it was closed to the tray.
pub fn show_main(app: &AppHandle) {
    take_close();
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    PENDING.lock().unwrap_or_else(|e| e.into_inner()).0 = true;
    // building a window waits on the event loop, so it must not run on it
    let app = app.clone();
    std::thread::spawn(move || {
        if build_main(&app).is_err() {
            // no window will collect them, so stop holding events
            take_pending();
            return;
        }
        std::thread::sleep(PENDING_WAIT);
        for (event, payload) in take_pending() {
            let _ = app.emit(&event, payload);
        }
    });
}

/// Builds the main window from the configuration, in its last place, and shows it.
fn build_main(app: &AppHandle) -> tauri::Result<()> {
    let config = app.config().app.windows.first().cloned().ok_or(tauri::Error::WindowNotFound)?;
    let window = tauri::WebviewWindowBuilder::from_config(app, &config)?.build()?;
    if let Some((place, size, max)) = *GEOMETRY.lock().unwrap_or_else(|e| e.into_inner()) {
        let _ = window.set_position(place);
        let _ = window.set_size(size);
        if max {
            let _ = window.maximize();
        }
    }
    platform::set_badge(&window, tracker::need_count(&app.state::<tracker::Tracker>().views(std::time::Instant::now())));
    window.show()?;
    window.set_focus()
}

/// Sends `event` to the front end, or holds it while the window is being rebuilt so the new page
/// gets it from `take_pending` once it is listening.
pub fn emit_main(app: &AppHandle, event: &str, payload: impl Serialize + Clone) {
    let mut pending = PENDING.lock().unwrap_or_else(|e| e.into_inner());
    if pending.0 {
        pending.1.push((event.to_string(), serde_json::to_value(payload).unwrap_or_default()));
    } else {
        drop(pending);
        let _ = app.emit(event, payload);
    }
}

/// Events held while the window was rebuilt, oldest first; later events are sent straight away.
pub fn take_pending() -> Vec<(String, serde_json::Value)> {
    let mut pending = PENDING.lock().unwrap_or_else(|e| e.into_inner());
    pending.0 = false;
    std::mem::take(&mut pending.1)
}

/// Builds and runs the desktop app.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let start_folder = std::env::current_dir()
        .ok()
        .and_then(|cwd| editor::folder_arg(&std::env::args().collect::<Vec<_>>(), &cwd))
        .map(|p| p.to_string_lossy().into_owned());
    tauri::Builder::default()
        // a second `espalier <folder>` hands its folder to the running window and exits
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            show_main(app);
            if let Some(folder) = editor::folder_arg(&args, std::path::Path::new(&cwd)) {
                emit_main(app, "open-folder", folder.to_string_lossy().into_owned());
            }
        }))
        .on_window_event(|window, event| {
            // the page saves first, then calls `hide_window`, which hides the window or quits
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && window.label() == "main"
                && let Some(prefs) = window.try_state::<std::sync::Mutex<prefs::Prefs>>()
            {
                let prefs = prefs.lock().unwrap_or_else(|e| e.into_inner()).clone();
                api.prevent_close();
                request_close(window.app_handle(), prefs.close_to_tray && !prefs.tips_seen.iter().any(|t| t == "tray"));
            }
        })
        .manage(commands::OpenRequest(std::sync::Mutex::new(start_folder)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(commands::HotkeyError::default())
        .manage(watch::Watchers::default())
        .manage(terminal::Terminals::default())
        .manage(tracker::Tracker::default())
        .setup(|app| {
            let prefs = app.path().app_data_dir().map(|dir| prefs::load(&dir)).unwrap_or_default();
            app.state::<tracker::Tracker>().set_quiet(std::time::Duration::from_secs(u64::from(prefs.idle_minutes) * 60));
            if let Err(message) = shortcut::register(app.handle(), &prefs.hotkey) {
                *app.state::<commands::HotkeyError>().0.lock().unwrap_or_else(|e| e.into_inner()) = Some(message);
            }
            app.manage(std::sync::Mutex::new(prefs));
            tracker::start(app.handle());
            tray::build(app.handle())?;
            tray::start_alerts(app.handle());
            // login start passes --hidden so the app starts in the tray, with no window built
            if !std::env::args().any(|a| a == "--hidden") {
                build_main(app.handle())?;
            }
            // old discard backups are only kept for two weeks
            if let Ok(dir) = commands::backups(app.handle()) {
                std::thread::spawn(move || git::discard::prune_backups(&dir, std::time::Duration::from_secs(14 * 24 * 3600)));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_repo,
            commands::scan_folder,
            commands::repo_status,
            commands::file_diff,
            commands::watch,
            commands::unwatch,
            commands::stage,
            commands::unstage,
            commands::stage_hunk,
            commands::unstage_hunk,
            commands::commit,
            commands::head_is_pushed,
            commands::fetch,
            commands::pull,
            commands::push,
            commands::discard,
            commands::discard_hunk,
            commands::undo_discard,
            commands::stash_list,
            commands::stash_push,
            commands::stash_apply,
            commands::stash_pop,
            commands::stash_drop,
            commands::branches,
            commands::create_worktree,
            commands::remove_worktree,
            commands::switch_branch,
            commands::worktree_summaries,
            commands::commits,
            commands::fetch_prune,
            commands::pull_rebase,
            commands::sync,
            commands::undo_last_commit,
            commands::stash_staged,
            commands::create_branch,
            commands::add_to_gitignore,
            commands::commit_files,
            commands::commit_file_diff,
            commands::compare,
            commands::list_prs,
            commands::pr_files,
            commands::pr_file_diff,
            commands::pr_commits,
            commands::drop_pr_refs,
            commands::pr_checks,
            commands::load_boards,
            commands::save_boards,
            commands::detect_editors,
            commands::open_in_editor,
            commands::take_open_request,
            commands::resolve_folder,
            commands::tracker_views,
            commands::tracker_seen,
            commands::get_prefs,
            commands::set_prefs,
            commands::hotkey_error,
            commands::hide_window,
            commands::take_pending_events,
            terminal::term_open,
            terminal::term_running,
            terminal::term_write,
            terminal::term_resize,
            terminal::term_close,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| match event {
            // the window closing to the tray is not the app quitting; Quit asks with an exit code
            tauri::RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            // no shell outlives the app
            tauri::RunEvent::Exit => app.state::<terminal::Terminals>().close_all(),
            _ => {}
        });
}
