//! Stashes. The list is shared by every worktree of a repository.

use crate::error::AppError;
use crate::git::exec::{run_git, Mode};
use serde::Serialize;
use std::path::Path;

/// One stash entry.
#[derive(Serialize, Debug, Clone)]
pub struct Stash {
    pub index: u32,
    pub oid: String,
    pub message: String,
}

/// All stashes, newest first.
pub fn list(worktree: &Path) -> Result<Vec<Stash>, AppError> {
    let out = run_git(worktree, Mode::Read, &["stash", "list", "-z", "--format=%H%x1f%gs"], None)?;
    Ok(String::from_utf8_lossy(&out)
        .split('\0')
        .filter(|r| !r.is_empty())
        .enumerate()
        .map(|(i, r)| {
            let (oid, message) = r.split_once('\x1f').unwrap_or((r, ""));
            Stash { index: i as u32, oid: oid.to_string(), message: message.to_string() }
        })
        .collect())
}

/// Saves local changes as a new stash.
pub fn push(worktree: &Path, message: &str, include_untracked: bool) -> Result<String, AppError> {
    let mut args = vec!["stash", "push"];
    if include_untracked {
        args.push("--include-untracked");
    }
    if !message.trim().is_empty() {
        args.extend(["-m", message]);
    }
    text(run_git(worktree, Mode::Write, &args, None)?)
}

/// Saves only the staged changes as a new stash; unstaged edits stay in place.
/// Refused, with nothing changed, when a staged file has more unstaged edits on the same lines.
pub fn push_staged(worktree: &Path, message: &str) -> Result<String, AppError> {
    let mut args = vec!["stash", "push", "--staged"];
    if !message.trim().is_empty() {
        args.extend(["-m", message]);
    }
    let before = list(worktree)?;
    match run_git(worktree, Mode::Write, &args, None) {
        // git has stored the stash by the time it finds out it cannot take the changes out of the files
        Err(AppError::Git { stderr, .. }) if stderr.contains("Cannot remove worktree changes") => {
            let after = list(worktree)?;
            if after.len() == before.len() + 1 {
                drop_entry(worktree, 0, &after[0].oid)?;
            }
            Err(AppError::Refused("Some staged files also have unstaged edits on the same lines, so they cannot be stashed on their own. Stage those edits too, or stash everything.".into()))
        }
        out => text(out?),
    }
}

/// Applies a stash and keeps it. Works by commit id, so a shifted list cannot pick another stash.
pub fn apply(worktree: &Path, oid: &str) -> Result<String, AppError> {
    if !matches!(oid.len(), 40 | 64) || !oid.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::Stale);
    }
    text(run_git(worktree, Mode::Write, &["stash", "apply", oid], None)?)
}

/// Applies and removes a stash. `Stale` if the list changed since the user saw it.
pub fn pop(worktree: &Path, index: u32, oid: &str) -> Result<String, AppError> {
    checked(worktree, index, oid)?;
    let applied = apply(worktree, oid)?;
    drop_entry(worktree, index, oid)?;
    Ok(applied)
}

/// Removes a stash. `Stale` if the list changed since the user saw it.
pub fn drop(worktree: &Path, index: u32, oid: &str) -> Result<String, AppError> {
    checked(worktree, index, oid)?;
    drop_entry(worktree, index, oid)
}

/// Fails with `Stale` unless `stash@{index}` still points at `oid`.
fn checked(worktree: &Path, index: u32, oid: &str) -> Result<(), AppError> {
    match list(worktree)?.get(index as usize) {
        Some(s) if s.oid == oid => Ok(()),
        _ => Err(AppError::Stale),
    }
}

/// Drops `stash@{index}`. git only drops by position, and another program may stash between the
/// check and the drop, so a stash that turns out not to be `oid` is stored back and `Stale` returned.
fn drop_entry(worktree: &Path, index: u32, oid: &str) -> Result<String, AppError> {
    let before = list(worktree)?;
    let out = text(run_git(worktree, Mode::Write, &["stash", "drop", &format!("stash@{{{index}}}")], None)?)?;
    if out.contains(oid) {
        return Ok(out);
    }
    let dropped = out.rsplit_once('(').and_then(|(_, rest)| rest.split_once(')')).map(|(id, _)| id.trim().to_string());
    let Some(dropped) = dropped.filter(|d| d.bytes().all(|b| b.is_ascii_hexdigit()) && !d.is_empty()) else {
        return Err(AppError::Refused(format!("Could not tell which stash git dropped: {out}")));
    };
    let message = before.iter().find(|s| s.oid == dropped).map_or("restored by Espalier", |s| s.message.as_str()).to_string();
    run_git(worktree, Mode::Write, &["stash", "store", "-m", &message, &dropped], None)?;
    Err(AppError::Stale)
}

fn text(out: Vec<u8>) -> Result<String, AppError> {
    Ok(String::from_utf8_lossy(&out).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;

    #[test]
    fn a_drop_that_hits_another_stash_puts_it_back() {
        let repo = base();
        repo.write("a.txt", b"mine\n");
        push(repo.path(), "mine", false).unwrap();
        let mine = list(repo.path()).unwrap()[0].oid.clone();
        // an agent stashes between the check and the drop, so stash@{0} is now its stash
        repo.write("a.txt", b"agent\n");
        push(repo.path(), "agent", false).unwrap();
        let agent = list(repo.path()).unwrap()[0].oid.clone();
        assert!(matches!(drop_entry(repo.path(), 0, &mine), Err(AppError::Stale)));
        let after: Vec<_> = list(repo.path()).unwrap().into_iter().map(|s| (s.oid, s.message)).collect();
        assert!(after.iter().any(|(o, m)| *o == agent && m.contains("agent")), "{after:?}");
        assert!(after.iter().any(|(o, _)| *o == mine), "{after:?}");
    }

    #[test]
    fn apply_takes_a_commit_id_only() {
        let repo = base();
        assert!(matches!(apply(repo.path(), "--index"), Err(AppError::Stale)));
    }

    fn base() -> TempRepo {
        let repo = TempRepo::new();
        repo.write("a.txt", b"a\n");
        repo.commit_all("init");
        repo
    }

    #[test]
    fn push_and_pop_roundtrip() {
        let repo = base();
        repo.write("a.txt", b"changed\n");
        repo.write("new.txt", b"n\n");
        push(repo.path(), "work in progress", true).unwrap();
        assert_eq!(repo.read("a.txt"), b"a\n");
        assert!(!repo.path().join("new.txt").exists());
        let stashes = list(repo.path()).unwrap();
        assert_eq!(stashes.len(), 1);
        assert!(stashes[0].message.contains("work in progress"));
        pop(repo.path(), 0, &stashes[0].oid).unwrap();
        assert_eq!(repo.read("new.txt"), b"n\n");
        assert!(list(repo.path()).unwrap().is_empty());
    }

    #[test]
    fn drop_refused_when_list_shifted() {
        let repo = base();
        repo.write("a.txt", b"first\n");
        push(repo.path(), "first", false).unwrap();
        let seen = list(repo.path()).unwrap();
        repo.write("a.txt", b"second\n");
        push(repo.path(), "second", false).unwrap();
        assert!(matches!(drop(repo.path(), 0, &seen[0].oid), Err(AppError::Stale)));
        assert_eq!(list(repo.path()).unwrap().len(), 2);
    }

    #[test]
    fn conflicting_pop_keeps_stash() {
        let repo = base();
        repo.write("a.txt", b"stashed\n");
        push(repo.path(), "s", false).unwrap();
        repo.write("a.txt", b"committed\n");
        repo.commit_all("c");
        let s = list(repo.path()).unwrap();
        assert!(pop(repo.path(), 0, &s[0].oid).is_err());
        assert_eq!(list(repo.path()).unwrap().len(), 1);
    }

    #[test]
    fn apply_keeps_stash() {
        let repo = base();
        repo.write("a.txt", b"x\n");
        push(repo.path(), "s", false).unwrap();
        let s = list(repo.path()).unwrap();
        apply(repo.path(), &s[0].oid).unwrap();
        assert_eq!(repo.read("a.txt"), b"x\n");
        assert_eq!(list(repo.path()).unwrap().len(), 1);
    }

    #[test]
    fn stash_staged_with_unstaged_edits_on_the_same_lines_changes_nothing() {
        let repo = base();
        repo.write("a.txt", b"staged\n");
        repo.git(&["add", "a.txt"]);
        repo.write("a.txt", b"unstaged\n");
        assert!(matches!(push_staged(repo.path(), "x"), Err(AppError::Refused(_))));
        assert!(list(repo.path()).unwrap().is_empty(), "no stray stash");
        assert_eq!(repo.git(&["show", ":a.txt"]), "staged\n");
        assert_eq!(repo.read("a.txt"), b"unstaged\n");
    }

    #[test]
    fn stash_staged_leaves_unstaged_alone() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"a\n");
        repo.write("b.txt", b"b\n");
        repo.commit_all("init");
        repo.write("a.txt", b"A\n");
        repo.git(&["add", "a.txt"]);
        repo.write("b.txt", b"B\n");
        push_staged(repo.path(), "only staged").unwrap();
        assert_eq!(repo.read("a.txt"), b"a\n");
        assert_eq!(repo.read("b.txt"), b"B\n");
        assert_eq!(list(repo.path()).unwrap().len(), 1);
    }
}
