//! Watches worktrees and reports when something changed.

use crate::error::AppError;
use crate::git::exec::{run_git, Mode};
use crate::git::repo::canonical;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc::channel;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// A burst ends after this much silence.
const QUIET: Duration = Duration::from_millis(400);
/// A burst that never goes quiet is still reported this often.
const LONGEST: Duration = Duration::from_millis(1500);

/// Keeps watching until dropped.
pub struct WatchHandle {
    _watcher: RecommendedWatcher,
}

/// The folders that matter to one worktree: its files, the shared git folder, and its own git folder.
struct Scope {
    worktree: PathBuf,
    common: PathBuf,
    /// Same as `common` for the main worktree, `common/worktrees/<name>` for a linked one.
    own: PathBuf,
}

/// The path without the `\\?\` prefix Windows adds to long paths.
fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
}

impl Scope {
    /// True when a change to this path cannot alter what git shows for this worktree.
    ///
    /// Only the part below a watched root counts, so a repo stored under `target/` still works.
    fn ignored(&self, path: &Path) -> bool {
        let path = plain(path);
        // FETCH_HEAD is rewritten by every fetch and ORIG_HEAD by resets: not work in the worktree
        let lock = path.extension().is_some_and(|e| e == "lock") || path.file_name().is_some_and(|n| n == "FETCH_HEAD" || n == "ORIG_HEAD");
        if let Ok(rel) = path.strip_prefix(&self.common) {
            let main = self.own == self.common;
            return lock
                || match rel.iter().next().and_then(|p| p.to_str()) {
                    Some("refs" | "packed-refs") => false,
                    Some("worktrees") => main || !path.starts_with(&self.own),
                    Some("objects" | "logs") => true,
                    // the shared folder's own HEAD and index belong to the main worktree
                    _ => !main,
                };
        }
        if let Ok(rel) = path.strip_prefix(&self.worktree) {
            // shortcut: fixed list of heavy ignored folders, ask `git check-ignore` if others cause churn
            return rel.iter().any(|p| p == "node_modules" || p == "target");
        }
        false
    }

    /// True when the path is a branch, tag or this worktree's HEAD, so the history may look different.
    fn refs(&self, path: &Path) -> bool {
        let path = plain(path);
        let first = path.strip_prefix(&self.common).ok().and_then(|r| r.iter().next().map(|p| p.to_os_string()));
        matches!(first.as_ref().and_then(|p| p.to_str()), Some("refs" | "packed-refs"))
            || (path.parent() == Some(self.own.as_path()) && path.file_name().is_some_and(|n| n == "HEAD"))
    }
}

/// Calls `on_change` once after each burst of file or git changes in a worktree.
///
/// Its argument is true when branches, tags or HEAD moved during the burst.
pub fn watch_dirs(worktree: &Path, on_change: impl Fn(bool) + Send + 'static) -> Result<WatchHandle, AppError> {
    let failed = |e: notify::Error| AppError::Refused(format!("cannot watch folder: {e}"));
    let dir = |flag: &str| -> Result<PathBuf, AppError> {
        let out = run_git(worktree, Mode::Read, &["rev-parse", "--path-format=absolute", flag], None)?;
        Ok(PathBuf::from(canonical(Path::new(String::from_utf8_lossy(&out).trim()))))
    };
    let scope = Scope { worktree: PathBuf::from(canonical(worktree)), common: dir("--git-common-dir")?, own: dir("--git-dir")? };
    let common = scope.common.clone();
    let (tx, rx) = channel();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let refs = match event {
            Ok(e) if e.kind.is_access() => return,
            Ok(e) if e.paths.is_empty() => true,
            Ok(e) if e.paths.iter().all(|p| scope.ignored(p)) => return,
            Ok(e) => e.paths.iter().any(|p| scope.refs(p)),
            // lost events mean something changed
            Err(_) => true,
        };
        let _ = tx.send(refs);
    })
    .map_err(failed)?;
    watcher.watch(worktree, RecursiveMode::Recursive).map_err(failed)?;

    // a linked worktree keeps its index and branches outside its own folder
    if !common.starts_with(canonical(worktree)) {
        watcher.watch(&common, RecursiveMode::Recursive).map_err(failed)?;
    }

    std::thread::spawn(move || {
        while let Ok(first) = rx.recv() {
            let mut refs = first;
            let started = Instant::now();
            while started.elapsed() < LONGEST {
                match rx.recv_timeout(QUIET) {
                    Ok(r) => refs |= r,
                    Err(_) => break,
                }
            }
            on_change(refs);
        }
    });
    Ok(WatchHandle { _watcher: watcher })
}

/// Watched worktrees with the number of cards using each.
#[derive(Default)]
pub struct Watchers(Mutex<HashMap<String, (usize, WatchHandle)>>);

impl Watchers {
    /// Starts watching a worktree, or counts one more user of an existing watch.
    pub fn add(&self, worktree: &str, on_change: impl Fn(bool) + Send + 'static) -> Result<(), AppError> {
        let mut map = self.0.lock().unwrap_or_else(|e| e.into_inner());
        match map.get_mut(worktree) {
            Some(entry) => entry.0 += 1,
            None => {
                let handle = watch_dirs(Path::new(worktree), on_change)?;
                map.insert(worktree.to_string(), (1, handle));
            }
        }
        Ok(())
    }

    /// Stops every watch, for when the page that asked for them is gone.
    pub fn clear(&self) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clear();
    }

    /// Removes one user and stops watching when none are left.
    pub fn remove(&self, worktree: &str) {
        let mut map = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(entry) = map.get_mut(worktree) {
            entry.0 -= 1;
            if entry.0 == 0 {
                map.remove(worktree);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;
    use std::sync::mpsc::Receiver;

    fn watched(path: &Path) -> (WatchHandle, Receiver<()>) {
        let (tx, rx) = channel();
        let handle = watch_dirs(path, move |_| {
            let _ = tx.send(());
        })
        .unwrap();
        std::thread::sleep(Duration::from_millis(200));
        (handle, rx)
    }

    fn scope(worktree: &str, common: &str, own: &str) -> Scope {
        Scope { worktree: worktree.into(), common: common.into(), own: own.into() }
    }

    #[test]
    fn only_folders_below_the_watched_roots_are_ignored() {
        let w = scope("/x/target/wt", "/x/target/repo/.git", "/x/target/repo/.git/worktrees/wt");
        for seen in ["/x/target/repo/.git/refs/heads/a", "/x/target/wt/src/a.rs", "/x/target/wt/Cargo.lock"] {
            assert!(!w.ignored(Path::new(seen)), "{seen}");
        }
        for skipped in ["/x/target/wt/node_modules/a", "/x/target/wt/target/a", "/x/target/repo/.git/objects/ab/cd", "/x/target/repo/.git/worktrees/wt/index.lock"] {
            assert!(w.ignored(Path::new(skipped)), "{skipped}");
        }
        assert!(!w.ignored(Path::new("/elsewhere/target/a.rs")), "a path outside every root is never ignored");
    }

    #[test]
    fn git_activity_of_other_worktrees_is_ignored() {
        let linked = scope("/l", "/r/.git", "/r/.git/worktrees/l");
        for seen in ["/r/.git/worktrees/l/index", "/r/.git/worktrees/l/HEAD", "/r/.git/refs/heads/side", "/r/.git/packed-refs"] {
            assert!(!linked.ignored(Path::new(seen)), "{seen}");
        }
        for skipped in ["/r/.git/worktrees/other/index", "/r/.git/index", "/r/.git/HEAD", "/r/.git/logs/HEAD"] {
            assert!(linked.ignored(Path::new(skipped)), "{skipped}");
        }
        let main = scope("/r", "/r/.git", "/r/.git");
        for seen in ["/r/.git/index", "/r/.git/HEAD", "/r/.git/MERGE_HEAD", "/r/src/a.rs"] {
            assert!(!main.ignored(Path::new(seen)), "{seen}");
        }
        for skipped in ["/r/.git/worktrees/l/index", "/r/.git/index.lock", "/r/.git/logs/HEAD"] {
            assert!(main.ignored(Path::new(skipped)), "{skipped}");
        }
    }

    #[test]
    fn fetch_and_reset_notes_are_not_activity() {
        let main = scope("/r", "/r/.git", "/r/.git");
        let linked = scope("/l", "/r/.git", "/r/.git/worktrees/l");
        for (w, skipped) in [(&main, "/r/.git/FETCH_HEAD"), (&main, "/r/.git/ORIG_HEAD"), (&linked, "/r/.git/worktrees/l/FETCH_HEAD"), (&linked, "/r/.git/worktrees/l/ORIG_HEAD")] {
            assert!(w.ignored(Path::new(skipped)), "{skipped}");
        }
    }

    #[test]
    fn branch_and_head_moves_count_as_ref_changes() {
        let linked = scope("/l", "/r/.git", "/r/.git/worktrees/l");
        for refs in ["/r/.git/refs/heads/a", "/r/.git/packed-refs", "/r/.git/worktrees/l/HEAD"] {
            assert!(linked.refs(Path::new(refs)), "{refs}");
        }
        for not in ["/l/src/a.rs", "/r/.git/worktrees/l/index"] {
            assert!(!linked.refs(Path::new(not)), "{not}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn long_form_windows_paths_match_their_root() {
        let w = scope("F:/x/target/wt", "F:/x/.git", "F:/x/.git/worktrees/wt");
        assert!(!w.ignored(Path::new(r"\\?\F:\x\target\wt\a.rs")));
        assert!(w.ignored(Path::new(r"\\?\F:\x\target\wt\node_modules\a.js")));
    }

    #[test]
    fn ten_quick_writes_emit_one_event() {
        let repo = TempRepo::new();
        let (_handle, rx) = watched(repo.path());
        for i in 0..10 {
            repo.write("a.txt", format!("{i}").as_bytes());
        }
        rx.recv_timeout(Duration::from_secs(2)).expect("no event");
        assert!(rx.recv_timeout(Duration::from_millis(900)).is_err(), "more than one event");
    }

    #[test]
    fn commit_in_linked_worktree_emits() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"a");
        repo.commit_all("init");
        let linked = repo.path().parent().unwrap().join("linked");
        repo.git(&["worktree", "add", "-q", "-b", "side", linked.to_str().unwrap()]);
        let (_handle, rx) = watched(&linked);
        let out = std::process::Command::new("git")
            .current_dir(&linked)
            .args(["commit", "-q", "--allow-empty", "-m", "x"])
            .output()
            .unwrap();
        assert!(out.status.success());
        rx.recv_timeout(Duration::from_secs(2)).expect("no event");
    }
}
