//! The tray icon, its menu, and the "looks done" notification.

use crate::prefs::Prefs;
use crate::tracker::{need_count, Tracker, WtState, WtView};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, IconMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::{Action, ActionType, NotificationExt};

const TRAY_ID: &str = "main";
/// How often worktrees that just went quiet are announced.
const ALERT_EVERY: Duration = Duration::from_secs(15);

/// One line of the tray menu, in display order.
#[derive(Debug, Clone, PartialEq)]
pub enum TrayEntry {
    Header(String),
    Worktree { path: String, label: String, detail: String, state: WtState },
    Sep,
    Repo { label: String, items: Vec<TrayEntry> },
    Action { id: &'static str, label: String, accel: Option<String>, checked: Option<bool> },
}

/// Which of the three tray pictures to show.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TrayIcon {
    Quiet,
    Working,
    Needs,
}

/// Milliseconds since 1970, the unit `Prefs::paused_until` uses.
fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// "1 file" or "N files".
fn files(n: u32) -> String {
    if n == 1 { "1 file".into() } else { format!("{n} files") }
}

/// The branch, or the folder name for a detached worktree.
fn wt_label(v: &WtView) -> String {
    v.branch.clone().unwrap_or_else(|| v.path.rsplit(['/', '\\']).next().unwrap_or(&v.path).to_string())
}

/// How many active worktrees are listed above the repositories.
const ACTIVE_MAX: usize = 10;

/// A worktree's state in words.
fn detail(v: &WtView) -> String {
    match v.state {
        WtState::Done => format!("done? · {}", files(v.changed)),
        WtState::New => "new".into(),
        WtState::Working => "working".into(),
        WtState::Changes => format!("changes · {}", files(v.changed)),
        WtState::Quiet => "quiet".into(),
    }
}

/// "1 needs you · 1 working · 10 quiet" for one repository's worktrees.
fn summary(views: &[&WtView]) -> String {
    let count = |states: &[WtState]| views.iter().filter(|v| states.contains(&v.state)).count();
    let needs = count(&[WtState::Done, WtState::New]);
    let parts = [
        (needs, if needs == 1 { "needs you" } else { "need you" }),
        (count(&[WtState::Working]), "working"),
        (count(&[WtState::Changes]), "changed"),
        (count(&[WtState::Quiet]), "quiet"),
    ];
    parts.iter().filter(|(n, _)| *n > 0).map(|(n, word)| format!("{n} {word}")).collect::<Vec<_>>().join(" · ")
}

/// The tray menu for these worktrees and settings: a header, the active worktrees (needs you, then
/// working, then changed), one submenu per repository with all its worktrees, then the actions.
pub fn menu_model(views: &[WtView], prefs: &Prefs) -> Vec<TrayEntry> {
    let n = need_count(views);
    let header = match n {
        0 => "Espalier · nothing needs you".to_string(),
        1 => "Espalier · 1 needs you".to_string(),
        _ => format!("Espalier · {n} need you"),
    };
    let mut out = vec![TrayEntry::Header(header)];
    let entry = |v: &WtView, detail: String| TrayEntry::Worktree { path: v.path.clone(), label: wt_label(v), detail, state: v.state };
    let rank = |s: WtState| match s {
        WtState::Done | WtState::New => 0,
        WtState::Working => 1,
        WtState::Changes => 2,
        WtState::Quiet => 3,
    };
    let mut active: Vec<&WtView> = views.iter().filter(|v| v.state != WtState::Quiet).collect();
    active.sort_by_key(|v| rank(v.state));
    out.extend(active.iter().take(ACTIVE_MAX).map(|v| entry(v, format!("{} · {}", v.repo_name, detail(v)))));
    if !active.is_empty() {
        out.push(TrayEntry::Sep);
    }
    let mut repos: Vec<Vec<&WtView>> = Vec::new();
    for v in views {
        match repos.iter_mut().find(|r| r[0].repo_path == v.repo_path) {
            Some(r) => r.push(v),
            None => repos.push(vec![v]),
        }
    }
    out.extend(repos.iter().map(|r| TrayEntry::Repo {
        label: format!("{}\t{}", r[0].repo_name, summary(r)),
        items: r.iter().map(|v| entry(v, detail(v))).collect(),
    }));
    let action = |id, label: &str, accel: Option<String>, checked| TrayEntry::Action { id, label: label.into(), accel, checked };
    let pause = if prefs.paused(now_ms()) { "Resume alerts" } else { "Pause alerts for 1 hour" };
    if !views.is_empty() {
        out.push(TrayEntry::Sep);
    }
    out.extend([
        action("open", "Open Espalier", Some(prefs.hotkey.clone()), None),
        action("open_repo", "Open repo…", None, None),
        action("pause", pause, None, None),
        TrayEntry::Sep,
        action("login", "Start when I log in", None, Some(prefs.start_at_login)),
        action("quit", "Quit Espalier", None, None),
    ]);
    out
}

/// Needs when anything needs the user, else Working when an agent is busy, else Quiet.
pub fn icon_for(views: &[WtView]) -> TrayIcon {
    if need_count(views) > 0 {
        TrayIcon::Needs
    } else if views.iter().any(|v| v.state == WtState::Working) {
        TrayIcon::Working
    } else {
        TrayIcon::Quiet
    }
}

/// Title and body of the "looks done" notification for a worktree.
pub fn done_text(v: &WtView, idle_minutes: u8) -> (String, String) {
    let minutes = if idle_minutes == 1 { "1 minute".to_string() } else { format!("{idle_minutes} minutes") };
    (format!("{} looks done", wt_label(v)), format!("No changes for {minutes} · {} changed · {}", files(v.changed), v.repo_name))
}

fn picture(icon: TrayIcon) -> Image<'static> {
    let bytes: &[u8] = match icon {
        TrayIcon::Quiet => include_bytes!("../icons/tray-quiet.png"),
        TrayIcon::Working => include_bytes!("../icons/tray-working.png"),
        TrayIcon::Needs => include_bytes!("../icons/tray-needs.png"),
    };
    Image::from_bytes(bytes).expect("bundled tray icon")
}

/// A small filled circle in the worktree state's colour, for its menu row.
fn state_dot(state: WtState) -> Image<'static> {
    let (r, g, b) = match state {
        WtState::Working => (47, 129, 247),
        WtState::Done => (240, 136, 62),
        WtState::New => (163, 113, 247),
        WtState::Changes => (210, 153, 34),
        WtState::Quiet => (139, 148, 158),
    };
    const S: i32 = 16;
    let mut px = Vec::with_capacity((S * S * 4) as usize);
    for y in 0..S {
        for x in 0..S {
            let (dx, dy) = (x * 2 - S + 1, y * 2 - S + 1);
            let inside = dx * dx + dy * dy <= 10 * 10;
            px.extend_from_slice(&[r, g, b, if inside { 255 } else { 0 }]);
        }
    }
    Image::new_owned(px, S as u32, S as u32)
}

fn current_prefs(app: &AppHandle) -> Prefs {
    app.state::<Mutex<Prefs>>().lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// One model line as a native menu item.
fn native_item(app: &AppHandle, entry: &TrayEntry) -> tauri::Result<Box<dyn IsMenuItem<tauri::Wry>>> {
    Ok(match entry {
        TrayEntry::Header(text) => Box::new(MenuItem::new(app, text, false, None::<&str>)?),
        // a tab right-aligns the state, like a shortcut
        TrayEntry::Worktree { path, label, detail, state } => {
            Box::new(IconMenuItem::with_id(app, format!("wt:{path}"), format!("{label}\t{detail}"), true, Some(state_dot(*state)), None::<&str>)?)
        }
        TrayEntry::Repo { label, items } => {
            let sub = Submenu::new(app, label, true)?;
            for item in items {
                sub.append(native_item(app, item)?.as_ref())?;
            }
            Box::new(sub)
        }
        TrayEntry::Sep => Box::new(PredefinedMenuItem::separator(app)?),
        TrayEntry::Action { id, label, accel, checked } => {
            let text = accel.as_ref().map_or(label.clone(), |a| format!("{label}\t{a}"));
            match checked {
                Some(on) => Box::new(CheckMenuItem::with_id(app, *id, text, true, *on, None::<&str>)?),
                None => Box::new(MenuItem::with_id(app, *id, text, true, None::<&str>)?),
            }
        }
    })
}

/// Builds the native menu from the model.
fn native_menu(app: &AppHandle, model: &[TrayEntry]) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::new(app)?;
    for entry in model {
        menu.append(native_item(app, entry)?.as_ref())?;
    }
    Ok(menu)
}

/// The menu and picture last put on the tray, so unchanged updates are skipped.
static SHOWN: Mutex<Option<(Vec<TrayEntry>, TrayIcon)>> = Mutex::new(None);

/// Brings the tray menu, tray picture and taskbar badge up to date with `views`.
pub fn refresh(app: &AppHandle, views: &[WtView]) {
    let model = menu_model(views, &current_prefs(app));
    let icon = icon_for(views);
    let count = need_count(views);
    let mut shown = SHOWN.lock().unwrap_or_else(|e| e.into_inner());
    if shown.as_ref() == Some(&(model.clone(), icon)) {
        return;
    }
    let new_icon = shown.as_ref().is_none_or(|(_, old)| *old != icon);
    *shown = Some((model.clone(), icon));
    // tray calls wait for the main thread, and its menu clicks take this lock: post them there in order instead of waiting under it
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || put_on_tray(&handle, &model, icon, new_icon, count));
}

/// Puts a menu, picture, tooltip and badge on the tray; runs on the main thread.
fn put_on_tray(app: &AppHandle, model: &[TrayEntry], icon: TrayIcon, new_icon: bool, count: usize) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = native_menu(app, model) {
            let _ = tray.set_menu(Some(menu));
        }
        if new_icon {
            let _ = tray.set_icon(Some(picture(icon)));
        }
        if let Some(TrayEntry::Header(text)) = model.first() {
            let _ = tray.set_tooltip(Some(text));
        }
    }
    if let Some(window) = app.get_webview_window("main") {
        crate::platform::set_badge(&window, count);
    }
}

/// Rebuilds the tray from the tracker's current views, after a settings change.
pub fn refresh_now(app: &AppHandle) {
    refresh(app, &app.state::<Tracker>().views(Instant::now()));
}

/// Shows the window and asks the front end to focus `worktree` in its repo group.
fn focus_worktree(app: &AppHandle, worktree: &str) {
    crate::show_main(app);
    crate::emit_main(app, "focus-worktree", worktree.to_string());
}

fn on_menu(app: &AppHandle, id: &str) {
    if let Some(path) = id.strip_prefix("wt:") {
        return focus_worktree(app, path);
    }
    match id {
        "open" => crate::show_main(app),
        "open_repo" => {
            crate::show_main(app);
            crate::emit_main(app, "open-palette", "open-repo");
        }
        "pause" => {
            let until = if current_prefs(app).paused(now_ms()) { None } else { Some(now_ms() + 3_600_000) };
            let _ = crate::commands::apply_prefs(app, &serde_json::json!({ "paused_until": until }));
        }
        "login" => {
            let on = current_prefs(app).start_at_login;
            let _ = crate::commands::apply_prefs(app, &serde_json::json!({ "start_at_login": !on }));
            // the check mark flips by itself on click; redraw it from the saved setting
            *SHOWN.lock().unwrap_or_else(|e| e.into_inner()) = None;
            refresh_now(app);
        }
        "quit" => app.exit(0),
        _ => {}
    }
}

/// Puts the tray icon up and keeps it, the badge and the menu in step with the tracker.
pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let views = app.state::<Tracker>().views(Instant::now());
    let model = menu_model(&views, &current_prefs(app));
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(picture(icon_for(&views)))
        .tooltip("Espalier")
        .menu(&native_menu(app, &model)?)
        // windows: left-click opens the window and right-click the menu; macOS: any click opens the menu
        .show_menu_on_left_click(crate::platform::tray_menu_on_left_click())
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event
                && crate::platform::tray_click_opens_window()
            {
                crate::show_main(tray.app_handle());
            }
        })
        .build(app)?;
    let handle = app.clone();
    app.state::<Tracker>().on_update(move |views| refresh(&handle, views));
    Ok(())
}

/// Every 15 seconds announces worktrees that just went quiet, one notification each, unless paused.
/// "Show changes" (or a click on the notification) opens the window on that worktree.
pub fn start_alerts(app: &AppHandle) {
    let notes = app.notification();
    let _ = notes.register_action_types(vec![ActionType::builder("done")
        .actions(vec![Action::builder("show", "Show changes").build(), Action::builder("later", "Later").build()])
        .build()]);
    let handle = app.clone();
    let _ = notes.on_action(move |performed| {
        if !matches!(performed.action_id(), "show" | "tap") {
            return;
        }
        let worktree = performed.notification().and_then(|n| n.extra().get("worktree")).and_then(|w| w.as_str()).map(String::from);
        match worktree {
            Some(path) => focus_worktree(&handle, &path),
            None => crate::show_main(&handle),
        }
    });
    let app = app.clone();
    std::thread::spawn(move || {
        let mut id: i32 = 0;
        loop {
            std::thread::sleep(ALERT_EVERY);
            // taken even while paused, so a paused spell is never announced later
            let done = app.state::<Tracker>().take_newly_done(Instant::now());
            let prefs = current_prefs(&app);
            if prefs.paused(now_ms()) {
                continue;
            }
            for v in done {
                let (title, body) = done_text(&v, prefs.idle_minutes);
                id = id.wrapping_add(1);
                let _ = app.notification().builder().id(id).title(title).body(body).action_type_id("done").extra("worktree", &v.path).show();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::prefs::Prefs;
    use crate::tracker::{WtState, WtView};

    fn view(path: &str, repo: &str, branch: &str, state: WtState, changed: u32) -> WtView {
        WtView { path: path.into(), repo_path: format!("F:/{repo}"), repo_name: repo.into(), branch: Some(branch.into()), state, changed, boards: vec![] }
    }

    fn fixture() -> Vec<WtView> {
        vec![
            view("F:/ai", "ai", "main", WtState::Quiet, 0),
            view("F:/ai-agent-a", "ai", "feat/a", WtState::Done, 6),
            view("F:/server", "server", "dev", WtState::Working, 2),
        ]
    }

    fn action(id: &'static str, label: &str, accel: Option<&str>, checked: Option<bool>) -> TrayEntry {
        TrayEntry::Action { id, label: label.into(), accel: accel.map(String::from), checked }
    }

    #[test]
    fn menu_model_matches_the_mockup_order() {
        let wt = |path: &str, label: &str, detail: &str, state| TrayEntry::Worktree { path: path.into(), label: label.into(), detail: detail.into(), state };
        assert_eq!(
            menu_model(&fixture(), &Prefs::default()),
            vec![
                TrayEntry::Header("Espalier · 1 needs you".into()),
                wt("F:/ai-agent-a", "feat/a", "ai · done? · 6 files", WtState::Done),
                wt("F:/server", "dev", "server · working", WtState::Working),
                TrayEntry::Sep,
                TrayEntry::Repo {
                    label: "ai\t1 needs you · 1 quiet".into(),
                    items: vec![wt("F:/ai", "main", "quiet", WtState::Quiet), wt("F:/ai-agent-a", "feat/a", "done? · 6 files", WtState::Done)],
                },
                TrayEntry::Repo { label: "server\t1 working".into(), items: vec![wt("F:/server", "dev", "working", WtState::Working)] },
                TrayEntry::Sep,
                action("open", "Open Espalier", Some("Ctrl+Alt+Shift+E"), None),
                action("open_repo", "Open repo…", None, None),
                action("pause", "Pause alerts for 1 hour", None, None),
                TrayEntry::Sep,
                action("login", "Start when I log in", None, Some(false)),
                action("quit", "Quit Espalier", None, None),
            ]
        );
    }

    #[test]
    fn a_quiet_board_lists_only_its_repositories() {
        let model = menu_model(&fixture()[..1], &Prefs::default());
        assert_eq!(model[0], TrayEntry::Header("Espalier · nothing needs you".into()));
        assert!(matches!(model[1], TrayEntry::Repo { .. }));
    }

    #[test]
    fn paused_shows_resume() {
        let prefs = Prefs { paused_until: Some(u64::MAX), ..Prefs::default() };
        assert!(menu_model(&fixture(), &prefs).contains(&action("pause", "Resume alerts", None, None)));
    }

    #[test]
    fn icon_prefers_needs_over_working() {
        assert_eq!(icon_for(&fixture()), TrayIcon::Needs);
        assert_eq!(icon_for(&fixture()[2..]), TrayIcon::Working);
        assert_eq!(icon_for(&fixture()[..1]), TrayIcon::Quiet);
    }

    #[test]
    fn done_text_counts_files() {
        let v = view("F:/x", "x", "b", WtState::Done, 1);
        assert_eq!(done_text(&v, 5), ("b looks done".to_string(), "No changes for 5 minutes · 1 file changed · x".to_string()));
    }
}
