//! Discarding changes, with a backup that can be put back.

use crate::error::AppError;
use crate::git::exec::{run_git, Mode};
use crate::git::repo::check_in_repo;
use crate::git::diff::{raw_hunks, Side};
use crate::git::index::stale_when_patch_fails;
use crate::git::status::fingerprint;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// A file the user chose to discard, with the fingerprint they saw.
#[derive(Deserialize, Debug, Clone)]
pub struct DiscardFile {
    pub path: String,
    pub fingerprint: Option<String>,
}

/// What one backup holds; written next to the saved copies.
#[derive(Serialize, Deserialize)]
struct Manifest {
    worktree: PathBuf,
    files: Vec<Saved>,
}

#[derive(Serialize, Deserialize)]
struct Saved {
    path: String,
    /// Name of the saved copy; None when the file did not exist.
    copy: Option<String>,
    /// Fingerprint right after the discard, to notice later edits.
    after: Option<String>,
}

/// Folder in the worktree's git folder where files wait while they are discarded; same drive as the files.
const ASIDE: &str = "espalier-discard";

/// Saves a copy of each file in `backups`, then throws away its changes. Returns the backup id.
///
/// Nothing changes when any file differs from what the user saw (`Stale`) or the backup fails.
/// A file is moved aside in one step before anything else, so a write by another program a moment
/// later creates a new file instead of being overwritten.
pub fn discard(worktree: &Path, files: &[DiscardFile], backups: &Path) -> Result<String, AppError> {
    let mut targets = Vec::new();
    for f in files {
        let full = check_in_repo(worktree, &f.path)?;
        refuse_links(&full, &f.path)?;
        if fingerprint(&full) != f.fingerprint {
            return Err(AppError::Stale);
        }
        targets.push((f, full));
    }

    // decided before anything moves, since a moved-aside file still counts as tracked
    // the whole index is listed, since `ls-files` takes paths only on its command line and thousands do not fit on Windows
    let listed = run_git(worktree, Mode::Read, &["ls-files", "-z"], None)?;
    let listed = String::from_utf8_lossy(&listed);
    let tracked: std::collections::HashSet<&str> = listed.split('\0').collect();
    let git_dir = run_git(worktree, Mode::Read, &["rev-parse", "--absolute-git-dir"], None)?;
    let aside_root = PathBuf::from(String::from_utf8_lossy(&git_dir).trim()).join(ASIDE);

    let id = format!("{}-{}", now_millis(), std::process::id());
    let dir = backups.join(&id);
    std::fs::create_dir_all(&dir)?;
    let aside = aside_root.join(&id);
    std::fs::create_dir_all(&aside)?;

    let mut moved = Vec::new();
    let mut saved = Vec::new();
    let mut step = || -> Result<(), AppError> {
        for (i, (f, full)) in targets.iter().enumerate() {
            let name = i.to_string();
            let copy = match std::fs::rename(full, aside.join(&name)) {
                Ok(()) => {
                    moved.push(i);
                    if fingerprint(&aside.join(&name)) != f.fingerprint {
                        return Err(AppError::Stale);
                    }
                    std::fs::copy(aside.join(&name), dir.join(&name))?;
                    Some(name)
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound && f.fingerprint.is_none() => None,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(AppError::Stale),
                Err(e) => return Err(e.into()),
            };
            saved.push(Saved { path: f.path.clone(), copy, after: None });
        }
        Ok(())
    };
    if let Err(e) = step() {
        for i in &moved {
            let full = &targets[*i].1;
            // a path something else has written meanwhile keeps that content; ours waits in the aside folder
            if std::fs::symlink_metadata(full).is_err() {
                let _ = std::fs::rename(aside.join(i.to_string()), full);
            }
        }
        let _ = std::fs::remove_dir(&aside);
        let _ = std::fs::remove_dir(&aside_root);
        let _ = std::fs::remove_dir_all(&dir);
        return Err(e);
    }

    let in_index: Vec<&str> = targets.iter().map(|(f, _)| f.path.as_str()).filter(|p| tracked.contains(p)).collect();
    let restored = if in_index.is_empty() { Ok(()) } else { put_back(worktree, &in_index) };
    let _ = std::fs::remove_dir_all(&aside);
    let _ = std::fs::remove_dir(&aside_root);
    if restored.is_err() {
        return Err(AppError::Refused(format!(
            "Another program wrote some of these files while they were being discarded, so they were left as it wrote them. The discarded versions are saved in {}.",
            dir.display()
        )));
    }

    for (s, (_, full)) in saved.iter_mut().zip(&targets) {
        s.after = fingerprint(full);
    }
    let manifest = Manifest { worktree: worktree.to_path_buf(), files: saved };
    std::fs::write(dir.join("manifest.json"), serde_json::to_vec(&manifest).map_err(|e| AppError::Refused(e.to_string()))?)?;
    Ok(id)
}

/// Throws away one unstaged block of a file, after saving a copy of the whole file. Returns the backup id,
/// which `undo_discard` puts back like any other discard.
///
/// The patch is rebuilt from a fresh diff, so a block that changed since the user saw it is refused
/// (`Stale`) and the file and backups stay as they were.
pub fn discard_hunk(worktree: &Path, path: &str, hunk_id: &str, backups: &Path) -> Result<String, AppError> {
    let full = check_in_repo(worktree, path)?;
    refuse_links(&full, path)?;
    let (header, hunks) = raw_hunks(worktree, path, Side::Unstaged)?;
    let (_, body) = hunks.into_iter().find(|(h, _)| h.id == hunk_id).ok_or(AppError::Stale)?;

    let id = format!("{}-{}", now_millis(), std::process::id());
    let dir = backups.join(&id);
    std::fs::create_dir_all(&dir)?;
    let applied = std::fs::copy(&full, dir.join("0")).map_err(AppError::from).and_then(|_| {
        let patch = [header, body].concat();
        run_git(worktree, Mode::Write, &["apply", "--reverse", "--whitespace=nowarn", "-"], Some(&patch))
            .map(drop)
            .map_err(stale_when_patch_fails)
    });
    if let Err(e) = applied {
        let _ = std::fs::remove_dir_all(&dir);
        return Err(e);
    }
    let manifest = Manifest {
        worktree: worktree.to_path_buf(),
        files: vec![Saved { path: path.into(), copy: Some("0".into()), after: fingerprint(&full) }],
    };
    std::fs::write(dir.join("manifest.json"), serde_json::to_vec(&manifest).map_err(|e| AppError::Refused(e.to_string()))?)?;
    Ok(id)
}

/// Writes the staged version of tracked files that are missing; refuses (`Stale`) to replace any that exist.
fn put_back(worktree: &Path, paths: &[&str]) -> Result<(), AppError> {
    match run_git(worktree, Mode::Write, &["checkout-index", "-q", "-z", "--stdin"], Some(paths.join("\0").as_bytes())) {
        Err(AppError::Git { .. }) => Err(AppError::Stale),
        other => other.map(drop),
    }
}

/// Puts the files of a discard back, unless they changed again since.
/// Deletes backup folders last changed more than `older_than` ago and returns how many went.
/// Plain files and anything unreadable are left alone.
pub fn prune_backups(backups: &Path, older_than: std::time::Duration) -> usize {
    let Ok(entries) = std::fs::read_dir(backups) else { return 0 };
    let now = std::time::SystemTime::now();
    entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|e| e.metadata().and_then(|m| m.modified()).is_ok_and(|t| now.duration_since(t).unwrap_or_default() >= older_than))
        .filter(|e| std::fs::remove_dir_all(e.path()).is_ok())
        .count()
}

pub fn undo_discard(backups: &Path, id: &str) -> Result<(), AppError> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit() || c == '-') {
        return Err(AppError::Refused("unknown backup".into()));
    }
    let dir = backups.join(id);
    let bytes = std::fs::read(dir.join("manifest.json"))?;
    let manifest: Manifest = serde_json::from_slice(&bytes).map_err(|e| AppError::Refused(e.to_string()))?;
    let mut targets = Vec::new();
    for s in &manifest.files {
        let full = check_in_repo(&manifest.worktree, &s.path)?;
        refuse_links(&full, &s.path)?;
        if fingerprint(&full) != s.after {
            return Err(AppError::Stale);
        }
        targets.push((s, full));
    }
    for (s, full) in targets {
        match &s.copy {
            Some(copy) => {
                if let Some(parent) = full.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                // the folders may have been swapped for links while we checked
                check_in_repo(&manifest.worktree, &s.path)?;
                refuse_links(&full, &s.path)?;
                std::fs::copy(dir.join(copy), &full)?;
            }
            None => std::fs::remove_file(&full)?,
        }
    }
    Ok(())
}

/// Refuses folders and links, which this module never writes through.
fn refuse_links(full: &Path, rel: &str) -> Result<(), AppError> {
    match std::fs::symlink_metadata(full) {
        Ok(m) if m.is_dir() || m.is_symlink() => {
            Err(AppError::Refused(format!("{rel} is a folder or link; handle it in a terminal.")))
        }
        _ => Ok(()),
    }
}

fn now_millis() -> u128 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::status::status;
    use crate::testutil::TempRepo;

    fn seen(repo: &TempRepo, path: &str) -> DiscardFile {
        DiscardFile { path: path.into(), fingerprint: fingerprint(&repo.path().join(path)) }
    }

    fn base() -> (TempRepo, tempfile::TempDir) {
        let repo = TempRepo::new();
        repo.write("a.txt", b"one\r\ntwo\r\n");
        repo.write("b.txt", b"b\n");
        repo.commit_all("init");
        (repo, tempfile::tempdir().unwrap())
    }

    /// Twenty numbered lines, with line 2 and line 18 replaced when given.
    fn twenty(two: &str, eighteen: &str) -> Vec<u8> {
        (1..=20).map(|i| match i { 2 => format!("{two}\n"), 18 => format!("{eighteen}\n"), _ => format!("line{i}\n") }).collect::<String>().into_bytes()
    }

    #[test]
    fn discards_more_paths_than_a_windows_command_line_holds() {
        let (repo, backups) = base();
        let names: Vec<String> = (0..300).map(|i| format!("{i}-{}.txt", "x".repeat(120))).collect();
        for n in &names {
            repo.write(n, b"old\n");
        }
        repo.commit_all("many");
        for n in &names {
            repo.write(n, b"new text\n");
        }
        let files: Vec<DiscardFile> = names.iter().map(|n| seen(&repo, n)).collect();
        discard(repo.path(), &files, backups.path()).unwrap();
        assert!(names.iter().all(|n| repo.read(n) == b"old\n"));
    }

    #[test]
    fn discard_hunk_reverts_one_block_and_can_be_undone() {
        let repo = TempRepo::new();
        repo.write("a.txt", &twenty("line2", "line18"));
        repo.commit_all("init");
        let backups = tempfile::tempdir().unwrap();
        repo.write("a.txt", &twenty("X2", "X18"));
        let d = crate::git::diff::file_diff(repo.path(), "a.txt", crate::git::diff::Side::Unstaged).unwrap();
        let id = discard_hunk(repo.path(), "a.txt", &d.hunks[0].id, backups.path()).unwrap();
        assert_eq!(repo.read("a.txt"), twenty("line2", "X18"));
        undo_discard(backups.path(), &id).unwrap();
        assert_eq!(repo.read("a.txt"), twenty("X2", "X18"));
    }

    #[test]
    fn discard_hunk_refuses_a_block_that_moved_and_leaves_the_file() {
        let repo = TempRepo::new();
        repo.write("a.txt", &twenty("line2", "line18"));
        repo.commit_all("init");
        let backups = tempfile::tempdir().unwrap();
        repo.write("a.txt", &twenty("X2", "line18"));
        let d = crate::git::diff::file_diff(repo.path(), "a.txt", crate::git::diff::Side::Unstaged).unwrap();
        repo.write("a.txt", &twenty("Y2", "line18"));
        let result = discard_hunk(repo.path(), "a.txt", &d.hunks[0].id, backups.path());
        assert!(matches!(result, Err(AppError::Stale)), "{result:?}");
        assert_eq!(repo.read("a.txt"), twenty("Y2", "line18"));
        assert_eq!(std::fs::read_dir(backups.path()).unwrap().count(), 0);
    }

    fn bump(repo: &TempRepo, path: &str, bytes: &[u8]) {
        // mtime resolution can hide a quick rewrite, so the size changes too
        std::thread::sleep(std::time::Duration::from_millis(20));
        repo.write(path, bytes);
    }

    #[test]
    fn changed_file_is_stale_and_untouched() {
        let (repo, backups) = base();
        repo.write("a.txt", b"edited\n");
        let file = seen(&repo, "a.txt");
        bump(&repo, "a.txt", b"edited by agent\n");
        assert!(matches!(discard(repo.path(), &[file], backups.path()), Err(AppError::Stale)));
        assert_eq!(repo.read("a.txt"), b"edited by agent\n");
    }

    #[test]
    fn one_stale_file_aborts_all() {
        let (repo, backups) = base();
        repo.write("a.txt", b"edited\n");
        repo.write("b.txt", b"edited b\n");
        let files = [seen(&repo, "a.txt"), seen(&repo, "b.txt")];
        bump(&repo, "b.txt", b"edited b again\n");
        assert!(discard(repo.path(), &files, backups.path()).is_err());
        assert_eq!(repo.read("a.txt"), b"edited\n");
    }

    #[test]
    fn tracked_discard_then_undo_is_byte_identical() {
        let (repo, backups) = base();
        repo.write("a.txt", b"mine\r\nchanged\r\n");
        let id = discard(repo.path(), &[seen(&repo, "a.txt")], backups.path()).unwrap();
        assert_eq!(repo.read("a.txt"), b"one\r\ntwo\r\n");
        undo_discard(backups.path(), &id).unwrap();
        assert_eq!(repo.read("a.txt"), b"mine\r\nchanged\r\n");
    }

    #[test]
    fn untracked_discard_then_undo() {
        let (repo, backups) = base();
        repo.write("dir/new.txt", b"new\n");
        let id = discard(repo.path(), &[seen(&repo, "dir/new.txt")], backups.path()).unwrap();
        assert!(!repo.path().join("dir/new.txt").exists());
        undo_discard(backups.path(), &id).unwrap();
        assert_eq!(repo.read("dir/new.txt"), b"new\n");
    }

    #[test]
    fn deleted_file_discard_then_undo_deletes_again() {
        let (repo, backups) = base();
        std::fs::remove_file(repo.path().join("b.txt")).unwrap();
        let id = discard(repo.path(), &[seen(&repo, "b.txt")], backups.path()).unwrap();
        assert_eq!(repo.read("b.txt"), b"b\n");
        undo_discard(backups.path(), &id).unwrap();
        assert!(!repo.path().join("b.txt").exists());
        assert_eq!(status(repo.path()).unwrap().changes[0].code, 'D');
    }

    #[test]
    fn undo_after_new_edit_refused() {
        let (repo, backups) = base();
        repo.write("a.txt", b"mine\n");
        let id = discard(repo.path(), &[seen(&repo, "a.txt")], backups.path()).unwrap();
        bump(&repo, "a.txt", b"agent wrote this\n");
        assert!(matches!(undo_discard(backups.path(), &id), Err(AppError::Stale)));
        assert_eq!(repo.read("a.txt"), b"agent wrote this\n");
    }

    #[test]
    fn put_back_never_overwrites_a_file_an_agent_recreated() {
        let (repo, _backups) = base();
        repo.write("a.txt", b"mine\n");
        std::fs::remove_file(repo.path().join("a.txt")).unwrap();
        repo.write("a.txt", b"agent wrote this\n");
        assert!(matches!(put_back(repo.path(), &["a.txt"]), Err(AppError::Stale)));
        assert_eq!(repo.read("a.txt"), b"agent wrote this\n");
    }

    #[test]
    fn discard_leaves_no_moved_aside_files() {
        let (repo, backups) = base();
        repo.write("a.txt", b"mine\n");
        repo.write("new.txt", b"new\n");
        discard(repo.path(), &[seen(&repo, "a.txt"), seen(&repo, "new.txt")], backups.path()).unwrap();
        assert!(!repo.path().join(".git").join(ASIDE).exists());
    }

    #[test]
    fn backup_write_failure_leaves_file() {
        let (repo, backups) = base();
        let blocked = backups.path().join("not-a-folder");
        std::fs::write(&blocked, b"").unwrap();
        repo.write("a.txt", b"mine\n");
        assert!(discard(repo.path(), &[seen(&repo, "a.txt")], &blocked).is_err());
        assert_eq!(repo.read("a.txt"), b"mine\n");
    }

    #[test]
    fn undo_refuses_a_file_replaced_by_a_link() {
        let (repo, backups) = base();
        repo.write("a.txt", b"mine\n");
        let id = discard(repo.path(), &[seen(&repo, "a.txt")], backups.path()).unwrap();
        let file = repo.path().join("a.txt");
        std::fs::remove_file(&file).unwrap();
        let outside = backups.path().join("outside.txt");
        std::fs::write(&outside, b"one\r\ntwo\r\n").unwrap();
        #[cfg(windows)]
        let linked = std::os::windows::fs::symlink_file(&outside, &file);
        #[cfg(unix)]
        let linked = std::os::unix::fs::symlink(&outside, &file);
        if linked.is_err() {
            eprintln!("skipped: this account cannot create links");
            return;
        }
        assert!(undo_discard(backups.path(), &id).is_err());
        assert_eq!(std::fs::read(&outside).unwrap(), b"one\r\ntwo\r\n");
    }

    #[test]
    fn outside_paths_refused() {
        let (repo, backups) = base();
        let file = DiscardFile { path: "../x".into(), fingerprint: None };
        assert!(matches!(discard(repo.path(), &[file], backups.path()), Err(AppError::Refused(_))));
    }

    #[test]
    fn prune_backups_removes_only_old_folders() {
        let (repo, backups) = base();
        let id = discard(repo.path(), &[seen(&repo, "a.txt")], backups.path()).unwrap();
        std::fs::write(backups.path().join("note.txt"), b"not a backup").unwrap();
        assert_eq!(prune_backups(backups.path(), std::time::Duration::from_secs(3600)), 0);
        assert!(backups.path().join(&id).exists());
        assert_eq!(prune_backups(backups.path(), std::time::Duration::ZERO), 1);
        assert!(!backups.path().join(&id).exists());
        assert!(backups.path().join("note.txt").exists());
        assert_eq!(prune_backups(&backups.path().join("missing"), std::time::Duration::ZERO), 0);
    }
}
