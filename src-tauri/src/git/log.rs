//! Commits for the graph card.

use crate::error::AppError;
use crate::git::diff::FileDiff;
use crate::git::exec::{run_git, Mode};
use crate::git::status::{parse_numstat, FileEntry};
use serde::Serialize;
use std::path::Path;

/// Most commits listed on each side of a branch compare.
const COMPARE_LIMIT: u32 = 500;

/// Commits one branch has and the other lacks, and the files the head side changed.
#[derive(Serialize, Debug)]
pub struct Compare {
    pub ahead: Vec<Commit>,
    pub behind: Vec<Commit>,
    pub files: Vec<FileEntry>,
}

/// One commit with what the graph needs to draw it.
#[derive(Serialize, Debug, Clone)]
pub struct Commit {
    pub oid: String,
    pub parents: Vec<String>,
    pub author: String,
    pub time: i64,
    pub refs: Vec<String>,
    pub subject: String,
}

/// Commits of `branch`, or of every branch, newest first, skipping `skip` and returning at most `limit`.
pub fn commits(repo: &Path, branch: Option<&str>, skip: u32, limit: u32) -> Result<Vec<Commit>, AppError> {
    let (skip, limit) = (format!("--skip={skip}"), format!("--max-count={limit}"));
    let mut args = vec![
        "log", "--date-order", "-z", "--format=%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s", &skip, &limit,
    ];
    let has_head = run_git(repo, Mode::Read, &["rev-parse", "--verify", "-q", "HEAD"], None).is_ok();
    match branch {
        Some(b) => args.extend(["--end-of-options", b]),
        None => {
            args.extend(["--branches", "--remotes", "--tags"]);
            if has_head {
                args.push("HEAD");
            }
        }
    }
    args.push("--");
    if branch.is_none() && !has_head && run_git(repo, Mode::Read, &["for-each-ref", "--count=1"], None)?.is_empty() {
        return Ok(Vec::new());
    }
    let out = run_git(repo, Mode::Read, &args, None)?;
    Ok(String::from_utf8_lossy(&out)
        .split('\0')
        .filter(|r| !r.trim().is_empty())
        .map(|record| {
            let mut f = record.trim_start_matches('\n').splitn(6, '\x1f');
            let mut next = || f.next().unwrap_or("").to_string();
            let (oid, parents, author, time, refs, subject) = (next(), next(), next(), next(), next(), next());
            Commit {
                oid,
                parents: parents.split(' ').filter(|p| !p.is_empty()).map(String::from).collect(),
                author,
                time: time.parse().unwrap_or(0),
                refs: refs.split(", ").filter(|r| !r.is_empty()).map(String::from).collect(),
                subject,
            }
        })
        .collect())
}

/// Refuses anything that is not a plain hex commit id, so it can never be read as an option or a range.
fn check_oid(oid: &str) -> Result<(), AppError> {
    if (7..=64).contains(&oid.len()) && oid.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err(AppError::Refused(format!("not a commit id: {oid}")))
    }
}

/// The first parent of a commit, or the empty tree for a root commit.
fn parent_or_empty(repo: &Path, oid: &str) -> Result<String, AppError> {
    match run_git(repo, Mode::Read, &["rev-parse", "--verify", "-q", &format!("{oid}^1")], None) {
        Ok(out) => Ok(String::from_utf8_lossy(&out).trim().to_string()),
        Err(_) => {
            let out = run_git(repo, Mode::Read, &["hash-object", "-t", "tree", "--stdin"], Some(b""))?;
            Ok(String::from_utf8_lossy(&out).trim().to_string())
        }
    }
}

/// Files changed from `from` to `to` (both resolved ids), with line counts.
pub fn diff_files(repo: &Path, from: &str, to: &str) -> Result<Vec<FileEntry>, AppError> {
    let diff = |kind: &str| run_git(repo, Mode::Read, &["diff", "--no-ext-diff", "--no-textconv", kind, "-z", "-M", from, to], None);
    let counts = parse_numstat(&diff("--numstat")?);
    let out = diff("--name-status")?;
    let text = String::from_utf8_lossy(&out);
    let mut fields = text.split('\0');
    let mut files = Vec::new();
    while let Some(status) = fields.next() {
        let Some(code) = status.chars().next() else { break };
        let first = fields.next().unwrap_or("").to_string();
        let (path, orig_path) = if matches!(code, 'R' | 'C') {
            (fields.next().unwrap_or("").to_string(), Some(first))
        } else {
            (first, None)
        };
        let (added, deleted) = counts.get(&path).copied().unwrap_or((None, None));
        files.push(FileEntry { path, orig_path, code: if code == 'T' { 'M' } else { code }, fingerprint: None, added, deleted });
    }
    Ok(files)
}

/// Files a commit changed against its first parent (everything, for a root commit).
pub fn commit_files(repo: &Path, oid: &str) -> Result<Vec<FileEntry>, AppError> {
    check_oid(oid)?;
    diff_files(repo, &parent_or_empty(repo, oid)?, oid)
}

/// Both versions of one file in a commit: before (at `orig_path` for a rename) and after.
/// A side where the file does not exist is empty.
pub fn commit_file_diff(repo: &Path, oid: &str, path: &str, orig_path: Option<&str>) -> Result<FileDiff, AppError> {
    check_oid(oid)?;
    let parent = parent_or_empty(repo, oid)?;
    let blob = |commit: &str, p: &str| run_git(repo, Mode::Read, &["cat-file", "blob", &format!("{commit}:{p}")], None).unwrap_or_default();
    Ok(FileDiff::from_bytes(blob(&parent, orig_path.unwrap_or(path)), blob(oid, path)))
}

/// Compares two branches: commits only `head` has, commits only `base` has, and the files `head` changed since they split.
pub fn compare(repo: &Path, base: &str, head: &str) -> Result<Compare, AppError> {
    crate::git::repo::check_branch(repo, base)?;
    crate::git::repo::check_branch(repo, head)?;
    let ahead = commits(repo, Some(&format!("{base}..{head}")), 0, COMPARE_LIMIT)?;
    let behind = commits(repo, Some(&format!("{head}..{base}")), 0, COMPARE_LIMIT)?;
    let (_, files) = crate::github::changed_files(repo, base, head)?;
    Ok(Compare { ahead, behind, files })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;

    #[test]
    fn commits_parses_refs_and_parents() {
        let repo = TempRepo::new();
        repo.write("a", b"1");
        repo.commit_all("first");
        repo.git(&["switch", "-q", "-c", "side"]);
        repo.write("b", b"2");
        repo.commit_all("on side | with bar");
        repo.git(&["switch", "-q", "main"]);
        repo.git(&["merge", "-q", "--no-ff", "-m", "merge side", "side"]);
        let all = commits(repo.path(), None, 0, 50).unwrap();
        assert_eq!(all.len(), 3);
        assert_eq!(all[0].subject, "merge side");
        assert_eq!(all[0].parents.len(), 2);
        assert!(all[0].refs.iter().any(|r| r.contains("main")));
        assert!(all.iter().any(|c| c.subject == "on side | with bar"));
        assert_eq!(commits(repo.path(), None, 1, 1).unwrap()[0].oid, all[1].oid);
        assert_eq!(commits(repo.path(), Some("side"), 0, 50).unwrap().len(), 2);
    }

    #[test]
    fn empty_repo_gives_nothing() {
        let repo = TempRepo::new();
        assert!(commits(repo.path(), None, 0, 50).unwrap().is_empty());
    }

    #[test]
    fn option_like_branch_is_not_an_option() {
        let repo = TempRepo::new();
        repo.write("a", b"1");
        repo.commit_all("first");
        assert!(commits(repo.path(), Some("--output=x"), 0, 5).is_err());
        assert!(!repo.path().join("x").exists());
    }

    fn head(repo: &TempRepo) -> String {
        repo.git(&["rev-parse", "HEAD"]).trim().to_string()
    }

    #[test]
    fn commit_files_lists_changed_files_with_counts() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"1\n2\n");
        repo.write("gone.txt", b"x\n");
        repo.commit_all("first");
        repo.write("a.txt", b"1\nB\n3\n");
        repo.write("new.txt", b"n\n");
        std::fs::remove_file(repo.path().join("gone.txt")).unwrap();
        repo.commit_all("second");
        let files = commit_files(repo.path(), &head(&repo)).unwrap();
        let get = |p: &str| files.iter().find(|f| f.path == p).unwrap();
        assert_eq!((get("a.txt").code, get("a.txt").added, get("a.txt").deleted), ('M', Some(2), Some(1)));
        assert_eq!(get("new.txt").code, 'A');
        assert_eq!(get("gone.txt").code, 'D');
        assert_eq!(files.len(), 3);
    }

    #[test]
    fn commit_files_of_root_commit() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"1\n2\n");
        repo.commit_all("first");
        let files = commit_files(repo.path(), &head(&repo)).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!((files[0].code, files[0].added), ('A', Some(2)));
    }

    #[test]
    fn commit_files_handles_renames() {
        let repo = TempRepo::new();
        repo.write("old name.txt", b"same\nlines\nhere\n");
        repo.commit_all("first");
        repo.git(&["mv", "old name.txt", "new name.txt"]);
        repo.commit_all("rename");
        let files = commit_files(repo.path(), &head(&repo)).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].code, 'R');
        assert_eq!(files[0].path, "new name.txt");
        assert_eq!(files[0].orig_path.as_deref(), Some("old name.txt"));
        assert_eq!((files[0].added, files[0].deleted), (Some(0), Some(0)));
    }

    #[test]
    fn commit_file_diff_shows_both_sides() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"old\n");
        repo.commit_all("first");
        let first = head(&repo);
        repo.git(&["mv", "a.txt", "b.txt"]);
        repo.write("b.txt", b"new\n");
        repo.commit_all("second");
        let d = commit_file_diff(repo.path(), &head(&repo), "b.txt", Some("a.txt")).unwrap();
        assert_eq!((d.old.as_str(), d.new.as_str()), ("old\n", "new\n"));
        let root = commit_file_diff(repo.path(), &first, "a.txt", None).unwrap();
        assert_eq!((root.old.as_str(), root.new.as_str()), ("", "old\n"));
    }

    #[test]
    fn commit_files_rejects_non_oid() {
        let repo = TempRepo::new();
        repo.write("a", b"1");
        repo.commit_all("first");
        assert!(matches!(commit_files(repo.path(), "HEAD; rm"), Err(AppError::Refused(_))));
        assert!(matches!(commit_file_diff(repo.path(), "--output=x", "a", None), Err(AppError::Refused(_))));
        assert!(matches!(compare(repo.path(), "a..b", "main"), Err(AppError::Refused(_))));
    }

    #[test]
    fn compare_lists_commits_each_side_lacks() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"1\n");
        repo.commit_all("base");
        repo.git(&["switch", "-q", "-c", "feature"]);
        repo.write("f.txt", b"f\n");
        repo.commit_all("on feature");
        repo.git(&["switch", "-q", "main"]);
        repo.write("m.txt", b"m\n");
        repo.commit_all("on main");
        let c = compare(repo.path(), "main", "feature").unwrap();
        assert_eq!(c.ahead.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(), ["on feature"]);
        assert_eq!(c.behind.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(), ["on main"]);
        assert_eq!(c.files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["f.txt"]);
    }
}
