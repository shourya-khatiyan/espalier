//! Working tree status.

use crate::error::AppError;
use crate::git::exec::{run_git, Mode};
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

/// Untracked files bigger than this get no line count, so huge files are never read.
const COUNT_LIMIT: u64 = 1 << 20;

/// One changed file. `code` is M, A, D, R, C or U (untracked, or conflicted).
/// `added` and `deleted` are line counts; None for binary, too large, conflicted or unknown.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct FileEntry {
    pub path: String,
    pub orig_path: Option<String>,
    pub code: char,
    pub fingerprint: Option<String>,
    pub added: Option<u32>,
    pub deleted: Option<u32>,
}

/// Branch position and changed files of one worktree.
#[derive(Serialize, Debug, Default)]
pub struct RepoStatus {
    pub branch: Option<String>,
    pub head: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub conflicts: Vec<FileEntry>,
    pub staged: Vec<FileEntry>,
    pub changes: Vec<FileEntry>,
}

/// Kind, size and modification time of a file, or None when it does not exist.
pub fn fingerprint(file: &Path) -> Option<String> {
    let meta = std::fs::symlink_metadata(file).ok()?;
    let nanos = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos();
    let kind = if meta.is_symlink() { "link" } else if meta.is_dir() { "dir" } else { "file" };
    Some(format!("{kind}:{}:{nanos}", meta.len()))
}

/// Reads the status of a worktree, with line counts, without taking locks.
pub fn status(worktree: &Path) -> Result<RepoStatus, AppError> {
    let mut status = status_without_counts(worktree)?;
    add_counts(worktree, &mut status);
    Ok(status)
}

/// Reads the status of a worktree without line counts: for callers that only need the files,
/// since counting runs two diffs and reads every untracked file.
pub fn status_without_counts(worktree: &Path) -> Result<RepoStatus, AppError> {
    let out = run_git(
        worktree,
        Mode::Read,
        // renames are found whatever `status.renames` says, as the line counts below pair them too
        &["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--find-renames"],
        None,
    )?;
    Ok(parse(&String::from_utf8_lossy(&out), worktree))
}

/// Line counts per path from `git diff --numstat -z` output, keyed by the new path.
/// Binary files (`-` counts) map to `(None, None)`.
pub fn parse_numstat(bytes: &[u8]) -> HashMap<String, (Option<u32>, Option<u32>)> {
    let text = String::from_utf8_lossy(bytes);
    let mut fields = text.split('\0');
    let mut map = HashMap::new();
    while let Some(field) = fields.next() {
        let mut parts = field.splitn(3, '\t');
        let (Some(added), Some(deleted), Some(path)) = (parts.next(), parts.next(), parts.next()) else { continue };
        // a rename leaves the path empty and puts old and new paths in the next two fields
        let path = if path.is_empty() {
            fields.next();
            match fields.next() {
                Some(new) => new,
                None => continue,
            }
        } else {
            path
        };
        map.insert(path.to_string(), (added.parse().ok(), deleted.parse().ok()));
    }
    map
}

/// Lines in an untracked file, or None when it is binary, too large or unreadable.
fn count_new_file(file: &Path) -> Option<u32> {
    if std::fs::metadata(file).ok()?.len() > COUNT_LIMIT {
        return None;
    }
    let bytes = std::fs::read(file).ok()?;
    if bytes.contains(&0) {
        return None;
    }
    let lines = bytes.iter().filter(|&&b| b == b'\n').count() + usize::from(bytes.last().is_some_and(|&b| b != b'\n'));
    u32::try_from(lines).ok()
}

/// Fills line counts of staged and unstaged files. A failed count leaves the file without one.
fn add_counts(worktree: &Path, status: &mut RepoStatus) {
    let numstat = |args: &[&str]| run_git(worktree, Mode::Read, args, None).map(|b| parse_numstat(&b)).unwrap_or_default();
    if !status.staged.is_empty() {
        let map = numstat(&["diff", "--cached", "--numstat", "-z", "-M"]);
        for f in &mut status.staged {
            (f.added, f.deleted) = map.get(&f.path).copied().unwrap_or((None, None));
        }
    }
    if status.changes.iter().any(|f| f.code != 'U') {
        let map = numstat(&["diff", "--numstat", "-z"]);
        for f in status.changes.iter_mut().filter(|f| f.code != 'U') {
            (f.added, f.deleted) = map.get(&f.path).copied().unwrap_or((None, None));
        }
    }
    for f in status.changes.iter_mut().filter(|f| f.code == 'U') {
        if let Some(n) = count_new_file(&worktree.join(&f.path)) {
            (f.added, f.deleted) = (Some(n), Some(0));
        }
    }
}

/// Parses `git status --porcelain=v2 -z`.
fn parse(text: &str, worktree: &Path) -> RepoStatus {
    let mut status = RepoStatus::default();
    let entry = |path: &str, orig: Option<&str>, code: char| FileEntry {
        path: path.to_string(),
        orig_path: orig.map(str::to_string),
        code: if code == 'T' { 'M' } else { code },
        fingerprint: fingerprint(&worktree.join(path)),
        added: None,
        deleted: None,
    };
    let mut fields = text.split('\0');
    while let Some(field) = fields.next() {
        let (kind, rest) = field.split_once(' ').unwrap_or((field, ""));
        match kind {
            "#" => {
                let (key, value) = rest.split_once(' ').unwrap_or((rest, ""));
                match key {
                    "branch.oid" if value != "(initial)" => status.head = Some(value.to_string()),
                    "branch.head" if value != "(detached)" => status.branch = Some(value.to_string()),
                    "branch.upstream" => status.upstream = Some(value.to_string()),
                    "branch.ab" => {
                        let mut counts = value.split(' ').map(|n| n[1..].parse().unwrap_or(0));
                        status.ahead = counts.next().unwrap_or(0);
                        status.behind = counts.next().unwrap_or(0);
                    }
                    _ => {}
                }
            }
            "1" | "2" => {
                // the path is the last part and may contain spaces
                let parts: Vec<&str> = rest.splitn(if kind == "1" { 8 } else { 9 }, ' ').collect();
                let Some(path) = parts.last() else { continue };
                let orig = if kind == "2" { fields.next() } else { None };
                let mut xy = parts[0].chars();
                let (x, y) = (xy.next().unwrap_or('.'), xy.next().unwrap_or('.'));
                if x != '.' {
                    status.staged.push(entry(path, orig, x));
                }
                if y != '.' {
                    status.changes.push(entry(path, None, y));
                }
            }
            "u" => {
                if let Some(path) = rest.splitn(10, ' ').nth(9) {
                    status.conflicts.push(entry(path, None, 'U'));
                }
            }
            "?" => status.changes.push(entry(rest, None, 'U')),
            _ => {}
        }
    }
    status
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;

    fn paths(list: &[FileEntry]) -> Vec<&str> {
        list.iter().map(|f| f.path.as_str()).collect()
    }

    fn base() -> TempRepo {
        let repo = TempRepo::new();
        repo.write("a.txt", b"one\n");
        repo.commit_all("init");
        repo
    }

    #[test]
    fn a_staged_rename_is_one_row_with_counts_when_the_user_turned_renames_off() {
        let repo = base();
        repo.git(&["config", "status.renames", "false"]);
        repo.git(&["mv", "a.txt", "b.txt"]);
        let s = status(repo.path()).unwrap();
        assert_eq!(paths(&s.staged), ["b.txt"]);
        assert_eq!((s.staged[0].code, s.staged[0].added, s.staged[0].deleted), ('R', Some(0), Some(0)));
    }

    #[test]
    fn splits_staged_and_unstaged() {
        let repo = base();
        repo.write("a.txt", b"two\n");
        repo.git(&["add", "a.txt"]);
        repo.write("a.txt", b"three\n");
        let s = status(repo.path()).unwrap();
        assert_eq!(paths(&s.staged), ["a.txt"]);
        assert_eq!(paths(&s.changes), ["a.txt"]);
        assert_eq!(s.branch.as_deref(), Some("main"));
    }

    #[test]
    fn untracked_is_u() {
        let repo = base();
        repo.write("new/n.txt", b"n\n");
        let s = status(repo.path()).unwrap();
        assert_eq!(s.changes[0].code, 'U');
        assert_eq!(s.changes[0].path, "new/n.txt");
        assert!(s.changes[0].fingerprint.is_some());
    }

    #[test]
    fn rename_keeps_orig_path() {
        let repo = base();
        repo.git(&["mv", "a.txt", "b.txt"]);
        let s = status(repo.path()).unwrap();
        assert_eq!(s.staged[0].code, 'R');
        assert_eq!(s.staged[0].path, "b.txt");
        assert_eq!(s.staged[0].orig_path.as_deref(), Some("a.txt"));
    }

    #[test]
    fn conflict_listed_only_in_conflicts() {
        let repo = base();
        repo.git(&["switch", "-q", "-c", "other"]);
        repo.write("a.txt", b"other\n");
        repo.commit_all("other");
        repo.git(&["switch", "-q", "main"]);
        repo.write("a.txt", b"main\n");
        repo.commit_all("main");
        let _ = std::process::Command::new("git").current_dir(repo.path()).args(["merge", "other"]).output();
        let s = status(repo.path()).unwrap();
        assert_eq!(paths(&s.conflicts), ["a.txt"]);
        assert!(s.staged.is_empty() && s.changes.is_empty());
    }

    #[test]
    fn unborn_and_detached() {
        let empty = TempRepo::new();
        let s = status(empty.path()).unwrap();
        assert_eq!((s.head, s.branch.as_deref()), (None, Some("main")));

        let repo = base();
        repo.git(&["switch", "-q", "--detach"]);
        let s = status(repo.path()).unwrap();
        assert!(s.branch.is_none() && s.head.is_some());
    }

    fn counts(list: &[FileEntry], path: &str) -> (Option<u32>, Option<u32>) {
        let f = list.iter().find(|f| f.path == path).unwrap();
        (f.added, f.deleted)
    }

    #[test]
    fn status_reports_line_counts() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"1\n2\n3\n");
        repo.commit_all("init");
        repo.write("a.txt", b"1\nX\n3\n4\n5\n");
        let s = status(repo.path()).unwrap();
        assert_eq!(counts(&s.changes, "a.txt"), (Some(3), Some(1)));
        repo.git(&["add", "a.txt"]);
        let s = status(repo.path()).unwrap();
        assert_eq!(counts(&s.staged, "a.txt"), (Some(3), Some(1)));
    }

    #[test]
    fn untracked_counts_skip_binary_and_large() {
        let repo = base();
        repo.write("two.txt", b"a\nb\n");
        repo.write("bin.dat", b"a\0b\n");
        repo.write("big.txt", &vec![b'x'; 2 << 20]);
        let s = status(repo.path()).unwrap();
        assert_eq!(counts(&s.changes, "two.txt"), (Some(2), Some(0)));
        assert_eq!(counts(&s.changes, "bin.dat"), (None, None));
        assert_eq!(counts(&s.changes, "big.txt"), (None, None));
    }

    #[test]
    fn status_without_counts_reads_no_line_counts() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"1\n");
        repo.commit_all("init");
        repo.write("a.txt", b"1\n2\n");
        repo.write("new.txt", b"x\n");
        let s = status_without_counts(repo.path()).unwrap();
        assert_eq!(s.changes.len(), 2);
        assert!(s.changes.iter().all(|f| f.added.is_none() && f.deleted.is_none()));
    }

    #[test]
    fn counts_survive_odd_paths_and_renames() {
        let repo = TempRepo::new();
        repo.write("dir with space/ünï.txt", b"1\n");
        repo.write("old.txt", b"same\nlines\nhere\n");
        repo.commit_all("init");
        repo.write("dir with space/ünï.txt", b"1\n2\n");
        repo.git(&["mv", "old.txt", "new.txt"]);
        let s = status(repo.path()).unwrap();
        assert_eq!(counts(&s.changes, "dir with space/ünï.txt"), (Some(1), Some(0)));
        assert_eq!(counts(&s.staged, "new.txt"), (Some(0), Some(0)));
    }

    #[test]
    fn parse_numstat_reads_plain_binary_and_renames() {
        let map = parse_numstat(b"3\t1\ta.txt\0-\t-\tpic.png\x002\t0\t\0old name.txt\0new name.txt\0");
        assert_eq!(map["a.txt"], (Some(3), Some(1)));
        assert_eq!(map["pic.png"], (None, None));
        assert_eq!(map["new name.txt"], (Some(2), Some(0)));
        assert!(!map.contains_key("old name.txt"));
    }

    #[test]
    fn odd_paths_roundtrip() {
        let repo = base();
        let names = ["-n.txt", "[x].txt", "a b.txt", "é.txt"];
        for n in names {
            repo.write(n, b"x\n");
        }
        let s = status(repo.path()).unwrap();
        let mut got = paths(&s.changes);
        got.sort();
        assert_eq!(got, names);
    }
}
