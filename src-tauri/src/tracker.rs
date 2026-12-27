//! Tracks the worktrees of every repo group on every saved board, for the tray, badge and notification.
//! It runs on the Rust side so it keeps working while the window is hidden.

use crate::git::repo;
use crate::watch::{watch_dirs, WatchHandle};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// A change this recent means an agent is still working.
const WORKING: Duration = Duration::from_secs(60);
/// File counts are re-read at most this often per worktree.
const RECOUNT_GAP: Duration = Duration::from_secs(2);
/// Worktrees are re-listed this often even without branch events.
const RELIST: Duration = Duration::from_secs(60);

/// What a worktree shows in the tray and its repo group.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WtState {
    Working,
    Done,
    Changes,
    New,
    Quiet,
}

/// What the tracker remembers about one worktree.
#[derive(Default, Clone, Debug)]
pub struct WtEntry {
    pub last_change: Option<Instant>,
    pub seen_at: Option<Instant>,
    /// The "looks done" notification already fired for this quiet spell.
    pub notified: bool,
    pub changed: u32,
    pub conflicts: u32,
}

/// The state of a worktree at `now`. `quiet` is the idle time before "done?"; zero turns it off.
pub fn classify(e: &WtEntry, is_new: bool, now: Instant, quiet: Duration) -> WtState {
    if is_new {
        return WtState::New;
    }
    if let Some(last) = e.last_change {
        let age = now.saturating_duration_since(last);
        if age < WORKING {
            return WtState::Working;
        }
        let unseen = e.seen_at.is_none_or(|seen| seen < last);
        if unseen && !quiet.is_zero() && age >= quiet {
            return WtState::Done;
        }
    }
    if e.changed > 0 { WtState::Changes } else { WtState::Quiet }
}

/// A repo group found in the saved boards.
#[derive(Debug, Clone, PartialEq)]
pub struct RepoGroupRef {
    pub board: String,
    pub group_id: String,
    pub repo_path: String,
    /// Worktrees the user has already seen; any other is "new".
    pub seen_worktrees: Vec<String>,
}

/// The repo groups (groups with a `repo` field) of every board in the boards file.
pub fn repo_groups(boards: &Value) -> Vec<RepoGroupRef> {
    let text = |v: &Value| v.as_str().unwrap_or_default().to_string();
    let mut out = Vec::new();
    for board in boards["boards"].as_array().into_iter().flatten() {
        for g in board["groups"].as_array().into_iter().flatten() {
            let Some(repo_path) = g["repo"]["path"].as_str() else { continue };
            out.push(RepoGroupRef {
                board: text(&board["name"]),
                group_id: text(&g["id"]),
                repo_path: repo_path.to_string(),
                seen_worktrees: g["seenWorktrees"].as_array().into_iter().flatten().filter_map(|s| s.as_str().map(String::from)).collect(),
            });
        }
    }
    out
}

/// One worktree as the tray and the front end see it.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct WtView {
    pub path: String,
    /// The repo group's folder, as saved in the board.
    pub repo_path: String,
    pub repo_name: String,
    pub branch: Option<String>,
    pub state: WtState,
    pub changed: u32,
    /// Every (board name, group id) that shows this worktree.
    pub boards: Vec<(String, String)>,
}

/// How many worktrees need the user: unique paths that are done or new.
pub fn need_count(views: &[WtView]) -> usize {
    views.iter().filter(|v| matches!(v.state, WtState::Done | WtState::New)).map(|v| &v.path).collect::<HashSet<_>>().len()
}

/// One repository shown by one or more repo groups.
struct Repo {
    id: String,
    path: String,
    name: String,
    /// (path, branch, folder missing)
    worktrees: Vec<(String, Option<String>, bool)>,
    groups: Vec<(String, String)>,
    seen: HashSet<String>,
}

#[derive(Default)]
struct Inner {
    groups: Vec<RepoGroupRef>,
    repos: Vec<Repo>,
    entries: HashMap<String, WtEntry>,
    /// Worktrees seen in this run, before the board file catches up.
    seen: HashSet<String>,
    /// Per worktree: when its files were last counted, and whether another count is waiting.
    recount: HashMap<String, (Instant, bool)>,
    quiet: Duration,
}

type Hook = Box<dyn Fn(&[WtView]) + Send + Sync>;

/// Live state of every repo-group worktree. Methods take `now` where tests need fixed times.
#[derive(Default)]
pub struct Tracker {
    inner: Mutex<Inner>,
    watches: Mutex<HashMap<String, WatchHandle>>,
    hook: Mutex<Option<Hook>>,
}

impl Tracker {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Reads the repo groups from a new boards file and re-lists their worktrees.
    pub fn reload(&self, boards: &Value) {
        self.set_groups(boards);
        self.relist();
    }

    /// Reads the repo groups from a new boards file; their worktrees stay as they were until `relist`.
    pub fn set_groups(&self, boards: &Value) {
        self.lock().groups = repo_groups(boards);
    }

    /// Re-lists the worktrees of every repo group. A folder that is missing or not a repo is skipped.
    /// Drops its result when the groups changed meanwhile: whoever changed them lists again.
    pub fn relist(&self) {
        let groups = self.lock().groups.clone();
        let mut repos: Vec<Repo> = Vec::new();
        let mut all_opened = true;
        for g in &groups {
            let Ok(info) = repo::open_repo(Path::new(&g.repo_path)) else {
                all_opened = false;
                continue;
            };
            let repo = match repos.iter_mut().position(|r| r.id == info.id) {
                Some(i) => &mut repos[i],
                None => {
                    repos.push(Repo {
                        id: info.id.clone(),
                        path: g.repo_path.clone(),
                        name: info.name.clone(),
                        worktrees: info.worktrees.iter().map(|w| (w.path.clone(), w.branch.clone(), w.missing)).collect(),
                        groups: Vec::new(),
                        seen: HashSet::new(),
                    });
                    repos.last_mut().expect("just pushed")
                }
            };
            repo.groups.push((g.board.clone(), g.group_id.clone()));
            repo.seen.extend(g.seen_worktrees.iter().cloned());
        }
        let now = Instant::now();
        let mut inner = self.lock();
        if inner.groups != groups {
            return;
        }
        // worktrees never counted get a count on the next tick
        for (path, _, _) in repos.iter().flat_map(|r| &r.worktrees) {
            inner.recount.entry(path.clone()).or_insert((now.checked_sub(RECOUNT_GAP).unwrap_or(now), true));
        }
        // a repository that did not open just now keeps what is known about it
        if all_opened {
            let listed: HashSet<&String> = repos.iter().flat_map(|r| &r.worktrees).map(|(path, _, _)| path).collect();
            inner.entries.retain(|path, _| listed.contains(path));
            inner.recount.retain(|path, _| listed.contains(path));
            inner.seen.retain(|path| listed.contains(path));
        }
        inner.repos = repos;
    }

    /// Sets the idle time before a worktree "looks done"; zero turns it off.
    pub fn set_quiet(&self, quiet: Duration) {
        self.lock().quiet = quiet;
    }

    /// The user interacted with `worktree`: it is no longer new or done.
    pub fn seen(&self, worktree: &str) {
        let mut inner = self.lock();
        inner.seen.insert(worktree.to_string());
        inner.entries.entry(worktree.to_string()).or_default().seen_at = Some(Instant::now());
    }

    /// Files in `worktree` changed at `now`. Returns true when its files should be counted now;
    /// otherwise a count waits for `due_recounts`.
    pub fn changed(&self, worktree: &str, now: Instant) -> bool {
        let mut inner = self.lock();
        let e = inner.entries.entry(worktree.to_string()).or_default();
        e.last_change = Some(now);
        e.notified = false;
        match inner.recount.get_mut(worktree) {
            Some((at, pending)) if now.saturating_duration_since(*at) < RECOUNT_GAP => {
                *pending = true;
                false
            }
            _ => {
                inner.recount.insert(worktree.to_string(), (now, false));
                true
            }
        }
    }

    /// Worktrees whose held-back count may run at `now`; they are marked as counted.
    pub fn due_recounts(&self, now: Instant) -> Vec<String> {
        let mut inner = self.lock();
        let mut due = Vec::new();
        for (path, (at, pending)) in inner.recount.iter_mut() {
            if *pending && now.saturating_duration_since(*at) >= RECOUNT_GAP {
                (*at, *pending) = (now, false);
                due.push(path.clone());
            }
        }
        due
    }

    /// Counts the changed and conflicted files of `worktree` with git.
    pub fn recount(&self, worktree: &str) {
        let Ok(s) = crate::git::status::status_without_counts(Path::new(worktree)) else { return };
        let mut paths: Vec<&String> = s.conflicts.iter().chain(&s.staged).chain(&s.changes).map(|f| &f.path).collect();
        paths.sort();
        paths.dedup();
        let mut inner = self.lock();
        let e = inner.entries.entry(worktree.to_string()).or_default();
        (e.changed, e.conflicts) = (paths.len() as u32, s.conflicts.len() as u32);
    }

    /// Every tracked worktree with its state at `now`, one entry per worktree.
    pub fn views(&self, now: Instant) -> Vec<WtView> {
        let inner = self.lock();
        let mut out: Vec<WtView> = Vec::new();
        for r in &inner.repos {
            // a worktree whose folder was deleted without `git worktree prune` is gone, not new
            for (path, branch, _) in r.worktrees.iter().filter(|(_, _, missing)| !missing) {
                let e = inner.entries.get(path).cloned().unwrap_or_default();
                let is_new = !r.seen.contains(path) && !inner.seen.contains(path);
                out.push(WtView {
                    path: path.clone(),
                    repo_path: r.path.clone(),
                    repo_name: r.name.clone(),
                    branch: branch.clone(),
                    state: classify(&e, is_new, now, inner.quiet),
                    changed: e.changed,
                    boards: r.groups.clone(),
                });
            }
        }
        out
    }

    /// Worktrees that look done at `now` and were not announced yet in this quiet spell; marks them announced.
    pub fn take_newly_done(&self, now: Instant) -> Vec<WtView> {
        let done: Vec<WtView> = self.views(now).into_iter().filter(|v| v.state == WtState::Done).collect();
        let mut inner = self.lock();
        done.into_iter()
            .filter(|v| {
                let e = inner.entries.entry(v.path.clone()).or_default();
                !std::mem::replace(&mut e.notified, true)
            })
            .collect()
    }

    /// Runs `f` with the views every time they change (the tray and badge plug in here).
    pub fn on_update(&self, f: impl Fn(&[WtView]) + Send + Sync + 'static) {
        *self.hook.lock().unwrap_or_else(|e| e.into_inner()) = Some(Box::new(f));
    }

    /// Watches every listed worktree folder and stops watching ones no longer listed.
    fn sync_watches(&self, app: &AppHandle) {
        let wanted: HashSet<String> =
            self.lock().repos.iter().flat_map(|r| &r.worktrees).filter(|(_, _, missing)| !missing).map(|(p, _, _)| p.clone()).collect();
        let mut watches = self.watches.lock().unwrap_or_else(|e| e.into_inner());
        watches.retain(|p, _| wanted.contains(p));
        for path in wanted {
            if watches.contains_key(&path) {
                continue;
            }
            let (app, name) = (app.clone(), path.clone());
            // like the front end: a burst that moved branches re-lists, any other burst is activity
            let handle = watch_dirs(Path::new(&path), move |refs| {
                let tracker = app.state::<Tracker>();
                if refs {
                    tracker.relist();
                } else if tracker.changed(&name, Instant::now()) {
                    tracker.recount(&name);
                }
            });
            if let Ok(handle) = handle {
                watches.insert(path, handle);
            }
        }
    }
}

/// Starts the tracker for the app: loads the boards, then once a second counts held-back changes and,
/// when anything changed, emits `tracker` with the views and runs the update hook.
pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let tracker = app.state::<Tracker>();
        if let Ok(dir) = app.path().app_data_dir()
            && let Some(boards) = crate::store::peek_boards(&dir)
        {
            tracker.reload(&boards);
        }
        let mut listed = Instant::now();
        let mut last: Option<Vec<WtView>> = None;
        loop {
            let now = Instant::now();
            if now.duration_since(listed) >= RELIST {
                tracker.relist();
                listed = now;
            }
            tracker.sync_watches(&app);
            for path in tracker.due_recounts(now) {
                tracker.recount(&path);
            }
            let views = tracker.views(now);
            if last.as_ref() != Some(&views) {
                let _ = app.emit("tracker", &views);
                if let Some(hook) = tracker.hook.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
                    hook(&views);
                }
                last = Some(views);
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;
    use serde_json::json;
    use std::time::{Duration, Instant};

    const QUIET: Duration = Duration::from_secs(300);

    fn entry(last: Option<u64>, seen: Option<u64>, changed: u32, base: Instant) -> WtEntry {
        let at = |s: u64| base + Duration::from_secs(s);
        WtEntry { last_change: last.map(at), seen_at: seen.map(at), notified: false, changed, conflicts: 0 }
    }

    #[test]
    fn classify_new_beats_everything() {
        let t = Instant::now();
        assert_eq!(classify(&entry(Some(1000), None, 3, t), true, t + Duration::from_secs(1010), QUIET), WtState::New);
    }

    #[test]
    fn classify_working_within_a_minute() {
        let t = Instant::now();
        assert_eq!(classify(&entry(Some(1000), None, 3, t), false, t + Duration::from_secs(1059), QUIET), WtState::Working);
    }

    #[test]
    fn classify_done_after_quiet_and_unseen() {
        let t = Instant::now();
        assert_eq!(classify(&entry(Some(1000), None, 3, t), false, t + Duration::from_secs(1300), QUIET), WtState::Done);
        // between a minute and the quiet time it only has changes
        assert_eq!(classify(&entry(Some(1000), None, 3, t), false, t + Duration::from_secs(1200), QUIET), WtState::Changes);
    }

    #[test]
    fn classify_seen_after_change_is_not_done() {
        let t = Instant::now();
        assert_eq!(classify(&entry(Some(1000), Some(1100), 3, t), false, t + Duration::from_secs(1400), QUIET), WtState::Changes);
        assert_eq!(classify(&entry(Some(1000), Some(1100), 0, t), false, t + Duration::from_secs(1400), QUIET), WtState::Quiet);
    }

    #[test]
    fn classify_quiet_zero_never_done() {
        let t = Instant::now();
        assert_eq!(classify(&entry(Some(1000), None, 3, t), false, t + Duration::from_secs(5000), Duration::ZERO), WtState::Changes);
    }

    fn boards(groups: serde_json::Value) -> serde_json::Value {
        json!({"current": "A", "boards": [{"name": "A", "cards": [], "groups": groups}]})
    }

    #[test]
    fn repo_groups_reads_only_groups_with_repo() {
        let b = boards(json!([
            {"id": "g1", "title": "ai", "repo": {"id": "x", "name": "ai", "path": "F:/ai"}, "seenWorktrees": ["F:/ai"]},
            {"id": "g2", "title": "plain"}
        ]));
        let got = repo_groups(&b);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0], RepoGroupRef { board: "A".into(), group_id: "g1".into(), repo_path: "F:/ai".into(), seen_worktrees: vec!["F:/ai".into()] });
        assert!(repo_groups(&json!(null)).is_empty());
    }

    #[test]
    fn a_missing_repo_is_skipped() {
        let repo = TempRepo::new();
        let path = repo.path().to_string_lossy().into_owned();
        let tracker = Tracker::default();
        tracker.reload(&boards(json!([
            {"id": "g1", "repo": {"path": "Z:/no/such/folder"}},
            {"id": "g2", "repo": {"path": path}},
        ])));
        let views = tracker.views(Instant::now());
        assert_eq!(views.len(), 1);
    }

    #[test]
    fn a_deleted_worktree_folder_is_not_listed() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"a");
        repo.commit_all("first");
        let gone = repo.path().with_file_name(format!("{}-gone", repo.path().file_name().unwrap().to_string_lossy()));
        assert!(repo.git_ok(&["worktree", "add", "-b", "agent", &gone.to_string_lossy()]));
        std::fs::remove_dir_all(&gone).unwrap();
        let path = repo.path().to_string_lossy().into_owned();
        let tracker = Tracker::default();
        tracker.reload(&boards(json!([{"id": "g", "repo": {"path": path}}])));
        let views = tracker.views(Instant::now());
        assert_eq!(views.len(), 1, "only the main checkout: {:?}", views.iter().map(|v| &v.path).collect::<Vec<_>>());
    }

    #[test]
    fn a_worktree_on_two_boards_counts_once() {
        let repo = TempRepo::new();
        let path = repo.path().to_string_lossy().into_owned();
        let group = json!({"id": "g", "repo": {"path": path}, "seenWorktrees": []});
        let tracker = Tracker::default();
        tracker.reload(&json!({"current": "A", "boards": [
            {"name": "A", "cards": [], "groups": [group]},
            {"name": "B", "cards": [], "groups": [group]},
        ]}));
        let views = tracker.views(Instant::now());
        assert_eq!(views.len(), 1);
        assert_eq!(views[0].state, WtState::New);
        assert_eq!(views[0].boards, vec![("A".to_string(), "g".to_string()), ("B".to_string(), "g".to_string())]);
        assert_eq!(need_count(&views), 1);
    }

    #[test]
    fn new_is_against_seen_worktrees() {
        let repo = TempRepo::new();
        let path = repo.path().to_string_lossy().into_owned();
        let tracker = Tracker::default();
        tracker.reload(&boards(json!([{"id": "g", "repo": {"path": path}, "seenWorktrees": []}])));
        let wt = tracker.views(Instant::now())[0].path.clone();
        assert_eq!(tracker.views(Instant::now())[0].state, WtState::New);
        tracker.seen(&wt);
        assert_ne!(tracker.views(Instant::now())[0].state, WtState::New);
        // a worktree already listed in the board is not new
        let other = Tracker::default();
        other.reload(&boards(json!([{"id": "g", "repo": {"path": path}, "seenWorktrees": [wt]}])));
        assert_eq!(other.views(Instant::now())[0].state, WtState::Quiet);
    }

    #[test]
    fn take_newly_done_fires_once_per_quiet_spell() {
        let repo = TempRepo::new();
        let path = repo.path().to_string_lossy().into_owned();
        let tracker = Tracker::default();
        tracker.set_quiet(QUIET);
        tracker.reload(&boards(json!([{"id": "g", "repo": {"path": path}, "seenWorktrees": [path]}])));
        let wt = tracker.views(Instant::now())[0].path.clone();
        tracker.seen(&wt);
        let t = Instant::now() + Duration::from_secs(10);
        tracker.changed(&wt, t);
        assert!(tracker.take_newly_done(t + Duration::from_secs(60)).is_empty());
        assert_eq!(tracker.take_newly_done(t + Duration::from_secs(301)).len(), 1);
        assert!(tracker.take_newly_done(t + Duration::from_secs(400)).is_empty());
        // new activity starts a new spell
        let t2 = t + Duration::from_secs(500);
        tracker.changed(&wt, t2);
        assert_eq!(tracker.take_newly_done(t2 + Duration::from_secs(301)).len(), 1);
    }

    #[test]
    fn bursts_recount_at_most_every_two_seconds() {
        let tracker = Tracker::default();
        let t = Instant::now();
        let recounts = (0..100).filter(|i| tracker.changed("F:/wt", t + Duration::from_millis(i * 10))).count();
        assert!(recounts <= 1, "{recounts}");
        // the held-back recount is due once two seconds have passed
        assert!(tracker.due_recounts(t + Duration::from_millis(1500)).is_empty());
        assert_eq!(tracker.due_recounts(t + Duration::from_millis(2100)), vec!["F:/wt".to_string()]);
        assert!(tracker.due_recounts(t + Duration::from_millis(2200)).is_empty());
    }
}
