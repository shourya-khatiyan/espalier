//! Fetch, pull and push. Never forced.

use crate::error::AppError;
use crate::git::exec::{run_git, run_git_both, Mode};
use crate::git::status::status_without_counts;
use std::path::Path;

/// Downloads new commits from all remotes.
pub fn fetch(worktree: &Path) -> Result<String, AppError> {
    talk(worktree, &["fetch", "--all"])
}

/// Downloads new commits and forgets remote branches that were deleted.
pub fn fetch_prune(worktree: &Path) -> Result<String, AppError> {
    talk(worktree, &["fetch", "--all", "--prune"])
}

/// Replays local commits on top of the upstream. Refuses while a rebase is already running.
/// If the pull's own rebase stops, it is undone, so nothing changes.
pub fn pull_rebase(worktree: &Path) -> Result<String, AppError> {
    let git_dir = String::from_utf8_lossy(&run_git(worktree, Mode::Read, &["rev-parse", "--absolute-git-dir"], None)?).trim().to_string();
    let rebasing = || ["rebase-merge", "rebase-apply"].iter().any(|d| Path::new(&git_dir).join(d).exists());
    if rebasing() {
        return Err(AppError::Refused("A rebase is in progress. Finish or abort it first.".into()));
    }
    match talk(worktree, &["pull", "--rebase"]) {
        Ok(out) => Ok(out),
        Err(e) => {
            // only undo the rebase this pull started
            if rebasing() {
                let _ = run_git(worktree, Mode::Write, &["rebase", "--abort"], None);
            }
            Err(e)
        }
    }
}

/// Pulls with rebase, then pushes. Nothing is pushed when the pull fails.
pub fn sync(worktree: &Path) -> Result<String, AppError> {
    let pulled = pull_rebase(worktree)?;
    Ok(joined(pulled.into_bytes(), push(worktree)?))
}

/// Fast-forwards the branch to its upstream; fails if the branches have diverged.
pub fn pull(worktree: &Path) -> Result<String, AppError> {
    talk(worktree, &["pull", "--ff-only", "--no-rebase"])
}

/// Pushes the branch, setting `origin` as upstream on first push.
pub fn push(worktree: &Path) -> Result<String, AppError> {
    let s = status_without_counts(worktree)?;
    let branch = s.branch.ok_or_else(|| AppError::Refused("Not on a branch, so there is nothing to push.".into()))?;
    if s.head.is_none() {
        return Err(AppError::Refused("Make a first commit before pushing.".into()));
    }
    if s.upstream.is_some() {
        talk(worktree, &["push"])
    } else {
        // "--" ends options, so a branch named like an option cannot become one
        talk(worktree, &["push", "-u", "origin", "--", &branch])
    }
}

/// Runs a git command that changes things and returns everything it said: stdout, then stderr.
fn talk(worktree: &Path, args: &[&str]) -> Result<String, AppError> {
    let (stdout, stderr) = run_git_both(worktree, Mode::Write, args, None)?;
    Ok(joined(stdout, stderr))
}

/// Stdout then stderr, each without trailing blank space, on separate lines; an empty part is left out.
fn joined(stdout: Vec<u8>, stderr: String) -> String {
    let out = String::from_utf8_lossy(&stdout);
    [out.trim_end(), stderr.trim_end()].iter().filter(|p| !p.is_empty()).copied().collect::<Vec<_>>().join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;

    fn base() -> TempRepo {
        let repo = TempRepo::new();
        repo.write("a.txt", b"a\n");
        repo.commit_all("init");
        repo
    }

    #[test]
    fn push_sets_upstream() {
        let repo = base();
        let bare = repo.add_origin();
        repo.git(&["switch", "-q", "-c", "feature"]);
        repo.write("b.txt", b"b\n");
        repo.commit_all("b");
        push(repo.path()).unwrap();
        assert_eq!(repo.git(&["rev-parse", "--abbrev-ref", "@{u}"]).trim(), "origin/feature");
        let other = repo.clone_of(&bare, "other");
        assert!(other.git_ok(&["rev-parse", "--verify", "origin/feature"]));
    }

    #[test]
    fn results_include_what_git_wrote_on_stderr() {
        let repo = base();
        let bare = repo.add_origin();
        repo.write("b.txt", b"b\n");
        repo.commit_all("b");
        // git reports where it pushed and fetched from on stderr
        assert!(push(repo.path()).unwrap().contains("To "), "push result");
        let other = repo.clone_of(&bare, "other");
        other.write("o.txt", b"o\n");
        other.commit_all("o");
        other.git(&["push", "-q"]);
        let fetched = fetch(repo.path()).unwrap();
        assert!(fetched.contains("From ") && fetched.contains("main"), "{fetched}");
    }

    #[test]
    fn joined_puts_stdout_first_and_skips_empty_parts() {
        assert_eq!(joined(b"out\n".to_vec(), "err".into()), "out\nerr");
        assert_eq!(joined(b"out".to_vec(), "err".into()), "out\nerr");
        assert_eq!(joined(Vec::new(), "err".into()), "err");
        assert_eq!(joined(b"out".to_vec(), String::new()), "out");
    }

    #[test]
    fn rejected_push_is_an_error_and_remote_unchanged() {
        let repo = base();
        let bare = repo.add_origin();
        let other = repo.clone_of(&bare, "other");
        other.write("o.txt", b"o\n");
        other.commit_all("other");
        other.git(&["push", "-q"]);
        let remote_head = other.git(&["rev-parse", "HEAD"]);
        repo.write("l.txt", b"l\n");
        repo.commit_all("local");
        assert!(matches!(push(repo.path()), Err(AppError::Git { .. })));
        fetch(repo.path()).unwrap();
        assert_eq!(repo.git(&["rev-parse", "origin/main"]), remote_head);
    }

    #[test]
    fn diverged_pull_fails_and_head_unchanged() {
        let repo = base();
        let bare = repo.add_origin();
        let other = repo.clone_of(&bare, "other");
        other.write("o.txt", b"o\n");
        other.commit_all("other");
        other.git(&["push", "-q"]);
        repo.write("l.txt", b"l\n");
        repo.commit_all("local");
        let before = repo.git(&["rev-parse", "HEAD"]);
        assert!(pull(repo.path()).is_err());
        assert_eq!(repo.git(&["rev-parse", "HEAD"]), before);
    }

    #[test]
    fn fast_forward_pull_works() {
        let repo = base();
        let bare = repo.add_origin();
        let other = repo.clone_of(&bare, "other");
        other.write("o.txt", b"o\n");
        other.commit_all("other");
        other.git(&["push", "-q"]);
        pull(repo.path()).unwrap();
        assert_eq!(repo.read("o.txt"), b"o\n");
    }

    #[test]
    fn detached_push_refused() {
        let repo = base();
        repo.add_origin();
        repo.git(&["switch", "-q", "--detach"]);
        assert!(matches!(push(repo.path()), Err(AppError::Refused(_))));
    }

    fn diverged() -> (TempRepo, TempRepo) {
        let repo = base();
        let bare = repo.add_origin();
        let other = repo.clone_of(&bare, "other");
        other.write("o.txt", b"o\n");
        other.commit_all("other");
        other.git(&["push", "-q"]);
        repo.write("l.txt", b"l\n");
        repo.commit_all("local");
        (repo, other)
    }

    #[test]
    fn sync_pulls_then_pushes() {
        let (repo, other) = diverged();
        sync(repo.path()).unwrap();
        assert_eq!(repo.read("o.txt"), b"o\n");
        other.git(&["pull", "-q", "--ff-only"]);
        assert_eq!(other.git(&["rev-parse", "HEAD"]), repo.git(&["rev-parse", "HEAD"]));
    }

    #[test]
    fn pull_rebase_conflict_changes_nothing() {
        let repo = base();
        let bare = repo.add_origin();
        let other = repo.clone_of(&bare, "other");
        other.write("a.txt", b"theirs\n");
        other.commit_all("theirs");
        other.git(&["push", "-q"]);
        repo.write("a.txt", b"mine\n");
        repo.commit_all("mine");
        let before = repo.git(&["rev-parse", "HEAD"]);
        assert!(pull_rebase(repo.path()).is_err());
        assert_eq!(repo.git(&["rev-parse", "HEAD"]), before);
        assert!(!repo.path().join(".git/rebase-merge").exists() && !repo.path().join(".git/rebase-apply").exists());
        assert_eq!(repo.read("a.txt"), b"mine\n");
    }

    #[test]
    fn pull_rebase_leaves_the_users_own_rebase_alone() {
        let repo = base();
        repo.add_origin();
        repo.git(&["switch", "-q", "-c", "side"]);
        repo.write("a.txt", b"side\n");
        repo.commit_all("side");
        repo.git(&["switch", "-q", "main"]);
        repo.write("a.txt", b"main\n");
        repo.commit_all("main");
        repo.git(&["switch", "-q", "side"]);
        assert!(!repo.git_ok(&["rebase", "main"]));
        assert!(matches!(pull_rebase(repo.path()), Err(AppError::Refused(_))));
        assert!(repo.path().join(".git/rebase-merge").exists() || repo.path().join(".git/rebase-apply").exists());
    }

    #[test]
    fn plain_fetch_keeps_gone_branches_and_prune_drops_them() {
        let repo = base();
        let bare = repo.add_origin();
        repo.git(&["push", "-q", "origin", "main:gone"]);
        fetch(repo.path()).unwrap();
        repo.git(&["push", "-q", "origin", "--delete", "gone"]);
        let _ = bare;
        repo.git(&["update-ref", "refs/remotes/origin/gone", "HEAD"]);
        fetch(repo.path()).unwrap();
        assert!(repo.git_ok(&["rev-parse", "--verify", "-q", "origin/gone"]));
        fetch_prune(repo.path()).unwrap();
        assert!(!repo.git_ok(&["rev-parse", "--verify", "-q", "origin/gone"]));
    }
}
