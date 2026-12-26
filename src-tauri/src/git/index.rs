//! Staging and committing.

use crate::error::AppError;
use crate::git::diff::{raw_hunks, Side};
use crate::git::exec::{run_git, Mode, PATHS_ON_STDIN};
use crate::git::repo::check_in_repo;
use std::path::Path;

/// Adds whole files to the index; an empty list adds every change.
pub fn stage(worktree: &Path, paths: &[String]) -> Result<(), AppError> {
    if paths.is_empty() {
        return run_git(worktree, Mode::Write, &["add", "-A", "--", "."], None).map(drop);
    }
    with_paths(worktree, &["add", "-A"], paths)
}

/// Runs a git command that changes the index on `paths`.
fn with_paths(worktree: &Path, args: &[&str], paths: &[String]) -> Result<(), AppError> {
    run_git(worktree, Mode::Write, &[args, &PATHS_ON_STDIN].concat(), Some(paths.join("\0").as_bytes())).map(drop)
}

/// Removes files from the index, keeping the working files.
pub fn unstage(worktree: &Path, paths: &[String]) -> Result<(), AppError> {
    if paths.is_empty() {
        return Ok(());
    }
    // an unborn branch has no HEAD to restore from, so the files leave the index instead
    let born = run_git(worktree, Mode::Read, &["rev-parse", "--verify", "-q", "HEAD"], None).is_ok();
    let args: &[&str] = if born { &["restore", "--staged"] } else { &["rm", "-q", "-r", "--cached", "--ignore-unmatch"] };
    with_paths(worktree, args, paths)
}

/// Stages one block of a file. `Stale` when the block no longer exists.
pub fn stage_hunk(worktree: &Path, path: &str, hunk_id: &str) -> Result<(), AppError> {
    apply_hunk(worktree, path, hunk_id, Side::Unstaged)
}

/// Unstages one block of a file. `Stale` when the block no longer exists.
pub fn unstage_hunk(worktree: &Path, path: &str, hunk_id: &str) -> Result<(), AppError> {
    apply_hunk(worktree, path, hunk_id, Side::Staged)
}

/// Rebuilds the patch from a fresh diff, so a block that changed since the user saw it is refused.
fn apply_hunk(worktree: &Path, path: &str, hunk_id: &str, side: Side) -> Result<(), AppError> {
    check_in_repo(worktree, path)?;
    let (header, hunks) = raw_hunks(worktree, path, side)?;
    let (_, body) = hunks.into_iter().find(|(h, _)| h.id == hunk_id).ok_or(AppError::Stale)?;
    let patch = [header, body].concat();
    let mut args = vec!["apply", "--cached", "--whitespace=nowarn"];
    if side == Side::Staged {
        args.push("--reverse");
    }
    args.push("-");
    run_git(worktree, Mode::Write, &args, Some(&patch)).map(drop).map_err(stale_when_patch_fails)
}

/// Git refusing a block patch means the file moved on since the diff was read: report it as stale.
pub(crate) fn stale_when_patch_fails(e: AppError) -> AppError {
    match e {
        AppError::Git { ref stderr, .. } if stderr.contains("patch does not apply") || stderr.contains("patch failed") => AppError::Stale,
        e => e,
    }
}

/// Commits the index and returns git's output.
///
/// An empty message is refused, except when amending, which then keeps the old message.
pub fn commit(worktree: &Path, message: &str, amend: bool) -> Result<String, AppError> {
    let empty = message.trim().is_empty();
    if empty && !amend {
        return Err(AppError::Refused("Write a commit message first.".into()));
    }
    let mut args = vec!["commit", "--cleanup=verbatim"];
    if amend {
        args.push("--amend");
    }
    if empty {
        args.push("--no-edit");
    } else {
        args.extend(["-F", "-"]);
    }
    let out = run_git(worktree, Mode::Write, &args, (!empty).then_some(message.as_bytes()))?;
    Ok(String::from_utf8_lossy(&out).into_owned())
}

/// Undoes the last commit and keeps its changes staged.
/// Refused for a commit that is pushed, has no parent, or is a merge, and then nothing changes.
pub fn undo_last_commit(worktree: &Path) -> Result<(), AppError> {
    let out = run_git(worktree, Mode::Read, &["rev-list", "--parents", "-n", "1", "HEAD"], None)?;
    let ids: Vec<String> = String::from_utf8_lossy(&out).split_whitespace().map(str::to_string).collect();
    let parents = ids.len().saturating_sub(1);
    if parents == 0 {
        return Err(AppError::Refused("This is the first commit, so there is nothing to undo it to.".into()));
    }
    if parents > 1 {
        return Err(AppError::Refused("The last commit is a merge. Undo it in a terminal.".into()));
    }
    if head_is_pushed(worktree)? {
        return Err(AppError::Refused("The last commit is already pushed. Undoing it would rewrite shared history.".into()));
    }
    // like `reset --soft HEAD~1`, but only if HEAD is still the commit checked above
    run_git(worktree, Mode::Write, &["update-ref", "-m", "undo last commit", "HEAD", &ids[1], &ids[0]], None).map(drop)
}

/// True when the current commit is already on a remote branch. An error means "cannot tell".
pub fn head_is_pushed(worktree: &Path) -> Result<bool, AppError> {
    let out = run_git(worktree, Mode::Read, &["branch", "-r", "--contains", "HEAD"], None)?;
    Ok(!out.iter().all(u8::is_ascii_whitespace))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::diff::file_diff;
    use crate::git::status::status;
    use crate::testutil::TempRepo;

    fn lines(a: &str, b: &str, eol: &str) -> Vec<u8> {
        (1..=20)
            .map(|i| match i {
                2 => a.to_string(),
                18 => b.to_string(),
                _ => format!("line{i}"),
            })
            .collect::<Vec<_>>()
            .join(eol)
            .into_bytes()
    }

    fn base() -> TempRepo {
        let repo = TempRepo::new();
        repo.write("a.txt", &lines("line2", "line18", "\n"));
        repo.commit_all("init");
        repo
    }

    fn index_text(repo: &TempRepo) -> String {
        repo.git(&["show", ":a.txt"])
    }

    #[test]
    fn stage_one_of_two_hunks() {
        let repo = base();
        repo.write("a.txt", &lines("X2", "X18", "\n"));
        let d = file_diff(repo.path(), "a.txt", Side::Unstaged).unwrap();
        stage_hunk(repo.path(), "a.txt", &d.hunks[0].id).unwrap();
        let idx = index_text(&repo);
        assert!(idx.contains("X2") && !idx.contains("X18"));
        assert_eq!(file_diff(repo.path(), "a.txt", Side::Unstaged).unwrap().hunks.len(), 1);
    }

    #[test]
    fn unstage_hunk_restores_index() {
        let repo = base();
        repo.write("a.txt", &lines("X2", "X18", "\n"));
        stage(repo.path(), &["a.txt".into()]).unwrap();
        let d = file_diff(repo.path(), "a.txt", Side::Staged).unwrap();
        unstage_hunk(repo.path(), "a.txt", &d.hunks[1].id).unwrap();
        let idx = index_text(&repo);
        assert!(idx.contains("X2") && idx.contains("line18"));
    }

    #[test]
    fn stale_hunk_refused_and_index_unchanged() {
        let repo = base();
        repo.write("a.txt", &lines("X2", "line18", "\n"));
        let d = file_diff(repo.path(), "a.txt", Side::Unstaged).unwrap();
        repo.write("a.txt", &lines("Y2", "line18", "\n"));
        let result = stage_hunk(repo.path(), "a.txt", &d.hunks[0].id);
        assert!(matches!(result, Err(AppError::Stale)), "{result:?}");
        assert!(index_text(&repo).contains("line2\n"));
    }

    #[test]
    fn crlf_repo_hunk_keeps_lf_in_index_and_disk_bytes() {
        let repo = TempRepo::new();
        repo.git(&["config", "core.autocrlf", "true"]);
        repo.write("a.txt", &lines("line2", "line18", "\r\n"));
        repo.commit_all("init");
        let edited = lines("X2", "X18", "\r\n");
        repo.write("a.txt", &edited);
        let d = file_diff(repo.path(), "a.txt", Side::Unstaged).unwrap();
        stage_hunk(repo.path(), "a.txt", &d.hunks[0].id).unwrap();
        let idx = index_text(&repo);
        assert!(idx.contains("X2\n") && !idx.contains('\r'));
        assert_eq!(repo.read("a.txt"), edited);
    }

    #[test]
    fn stages_and_unstages_more_paths_than_a_windows_command_line_holds() {
        let repo = base();
        let paths: Vec<String> = (0..300).map(|i| format!("{i}-{}.txt", "x".repeat(120))).collect();
        for p in &paths {
            repo.write(p, b"x\n");
        }
        stage(repo.path(), &paths).unwrap();
        assert_eq!(status(repo.path()).unwrap().staged.len(), 300);
        unstage(repo.path(), &paths[1..]).unwrap();
        assert_eq!(status(repo.path()).unwrap().staged.len(), 1);
    }

    #[test]
    fn stage_odd_paths() {
        let repo = base();
        let names: Vec<String> = ["-n.txt", "[x].txt", "a b.txt", "é.txt", "x.txt"].iter().map(|s| s.to_string()).collect();
        for n in &names {
            repo.write(n, b"x\n");
        }
        stage(repo.path(), &names[..2]).unwrap();
        let s = status(repo.path()).unwrap();
        let staged: Vec<_> = s.staged.iter().map(|f| f.path.clone()).collect();
        // as a pattern "[x].txt" would also match x.txt
        assert_eq!(staged, ["-n.txt", "[x].txt"]);
    }

    #[test]
    fn unstage_on_unborn_branch() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"a\n");
        stage(repo.path(), &[]).unwrap();
        unstage(repo.path(), &["a.txt".into()]).unwrap();
        let s = status(repo.path()).unwrap();
        assert!(s.staged.is_empty() && s.changes.len() == 1);
    }

    #[test]
    fn unstage_rename_puts_back_both_sides() {
        let repo = base();
        repo.git(&["mv", "a.txt", "b.txt"]);
        unstage(repo.path(), &["b.txt".into(), "a.txt".into()]).unwrap();
        assert!(status(repo.path()).unwrap().staged.is_empty());
    }

    #[test]
    fn index_lock_gives_git_error_with_message() {
        let repo = base();
        repo.write("a.txt", b"changed\n");
        repo.write(".git/index.lock", b"");
        match stage(repo.path(), &["a.txt".into()]) {
            Err(AppError::Git { stderr, .. }) => assert!(stderr.contains("index.lock")),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn commits_multiline_message_exactly() {
        let repo = base();
        repo.write("a.txt", b"x\n");
        stage(repo.path(), &[]).unwrap();
        commit(repo.path(), "title\n\nbody line\n# not a comment", false).unwrap();
        assert_eq!(repo.git(&["log", "-1", "--format=%B"]).trim_end(), "title\n\nbody line\n# not a comment");
    }

    #[test]
    fn empty_message_refused() {
        let repo = base();
        repo.write("a.txt", b"x\n");
        stage(repo.path(), &[]).unwrap();
        assert!(matches!(commit(repo.path(), "  \n", false), Err(AppError::Refused(_))));
        commit(repo.path(), "", true).unwrap();
        assert_eq!(repo.git(&["log", "-1", "--format=%s"]).trim(), "init");
        assert_eq!(repo.git(&["rev-list", "--count", "HEAD"]).trim(), "1");
    }

    #[test]
    fn failing_hook_returns_output_and_makes_no_commit() {
        let repo = base();
        repo.write(".git/hooks/pre-commit", b"#!/bin/sh\necho hook says no\nexit 1\n");
        // git skips a hook that is not executable
        #[cfg(unix)]
        std::fs::set_permissions(repo.path().join(".git/hooks/pre-commit"), std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        repo.write("a.txt", b"x\n");
        stage(repo.path(), &[]).unwrap();
        match commit(repo.path(), "msg", false) {
            Err(AppError::Git { stderr, .. }) => assert!(stderr.contains("hook says no"), "{stderr}"),
            other => panic!("{other:?}"),
        }
        assert_eq!(repo.git(&["rev-list", "--count", "HEAD"]).trim(), "1");
    }

    #[test]
    fn head_is_pushed_true_after_push() {
        let repo = base();
        assert!(!head_is_pushed(repo.path()).unwrap());
        repo.add_origin();
        assert!(head_is_pushed(repo.path()).unwrap());
        repo.write("a.txt", b"x\n");
        repo.commit_all("local");
        assert!(!head_is_pushed(repo.path()).unwrap());
    }

    fn two_commits() -> TempRepo {
        let repo = TempRepo::new();
        repo.write("a.txt", b"1\n");
        repo.commit_all("first");
        repo.write("a.txt", b"2\n");
        repo.commit_all("second");
        repo
    }

    #[test]
    fn undo_last_commit_keeps_changes_staged() {
        let repo = two_commits();
        let first = repo.git(&["rev-parse", "HEAD~1"]);
        undo_last_commit(repo.path()).unwrap();
        assert_eq!(repo.git(&["rev-parse", "HEAD"]), first);
        let s = status(repo.path()).unwrap();
        assert_eq!(s.staged.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["a.txt"]);
        assert_eq!(repo.read("a.txt"), b"2\n");
    }

    #[test]
    fn undo_last_commit_refuses_pushed_root_or_merge() {
        let root = TempRepo::new();
        root.write("a.txt", b"1\n");
        root.commit_all("first");
        assert!(matches!(undo_last_commit(root.path()), Err(AppError::Refused(_))));

        let pushed = two_commits();
        pushed.add_origin();
        let head = pushed.git(&["rev-parse", "HEAD"]);
        assert!(matches!(undo_last_commit(pushed.path()), Err(AppError::Refused(_))));
        assert_eq!(pushed.git(&["rev-parse", "HEAD"]), head);

        let merged = two_commits();
        merged.git(&["switch", "-q", "-c", "side", "HEAD~1"]);
        merged.write("b.txt", b"b\n");
        merged.commit_all("side");
        merged.git(&["switch", "-q", "main"]);
        merged.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);
        let head = merged.git(&["rev-parse", "HEAD"]);
        assert!(matches!(undo_last_commit(merged.path()), Err(AppError::Refused(_))));
        assert_eq!(merged.git(&["rev-parse", "HEAD"]), head);
    }

    #[test]
    fn stale_hunk_gives_plain_message() {
        let failed = AppError::Git { args: "apply".into(), stderr: "error: patch failed: a.txt:2\nerror: a.txt: patch does not apply".into(), code: 1 };
        assert!(matches!(stale_when_patch_fails(failed), AppError::Stale));
        let other = AppError::Git { args: "apply".into(), stderr: "fatal: unable to write new index file".into(), code: 128 };
        assert!(matches!(stale_when_patch_fails(other), AppError::Git { .. }));
    }
}
