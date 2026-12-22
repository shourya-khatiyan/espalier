//! File contents and hunks for the diff card.

use crate::error::AppError;
use crate::git::exec::{run_git, Mode};
use crate::git::repo::check_in_repo;
use crate::git::status::fingerprint;
use serde::{Deserialize, Serialize};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;

/// Which comparison to show.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Staged,
    Unstaged,
}

/// Why a file is not shown as text.
#[derive(Serialize, Debug, PartialEq)]
pub enum Notice {
    Binary,
    TooLarge,
    Link,
}

/// One block of changes. `id` changes when the block's content changes.
#[derive(Serialize, Debug, Clone)]
pub struct Hunk {
    pub id: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
}

/// Both versions of a file, with Windows line endings normalised for display.
#[derive(Serialize, Debug, Default)]
pub struct FileDiff {
    pub old: String,
    pub new: String,
    pub hunks: Vec<Hunk>,
    pub notice: Option<Notice>,
}

/// Files above this size are not shown as text.
const MAX_BYTES: usize = 1024 * 1024;

/// Unstaged compares the index to disk; staged compares HEAD to the index.
/// If the file changes while it is read, it is read once more so the text and blocks match.
pub fn file_diff(worktree: &Path, path: &str, side: Side) -> Result<FileDiff, AppError> {
    let file = check_in_repo(worktree, path)?;
    let before = fingerprint(&file);
    let diff = read_diff(worktree, path, side, &file)?;
    if fingerprint(&file) == before {
        return Ok(diff);
    }
    read_diff(worktree, path, side, &file)
}

/// One read of both versions and the blocks between them.
fn read_diff(worktree: &Path, path: &str, side: Side, file: &Path) -> Result<FileDiff, AppError> {
    let (old, new) = match side {
        Side::Unstaged => {
            if std::fs::symlink_metadata(file).is_ok_and(|m| m.is_symlink()) {
                return Ok(notice(Notice::Link));
            }
            if std::fs::metadata(file).is_ok_and(|m| m.len() as usize > MAX_BYTES) {
                return Ok(notice(Notice::TooLarge));
            }
            // a conflicted file has no stage 0, so compare against our side
            let index = blob(worktree, &format!(":{path}"))
                .or_else(|| blob(worktree, &format!(":2:{path}")))
                .unwrap_or_default();
            (index, std::fs::read(file).unwrap_or_default())
        }
        Side::Staged => {
            let head_name = renamed_from(worktree, path)?.unwrap_or_else(|| path.to_string());
            (
                blob(worktree, &format!("HEAD:{head_name}")).unwrap_or_default(),
                blob(worktree, &format!(":{path}")).unwrap_or_default(),
            )
        }
    };
    let mut diff = FileDiff::from_bytes(old, new);
    if diff.notice.is_none() {
        diff.hunks = raw_hunks(worktree, path, side)?.1.into_iter().map(|(h, _)| h).collect();
    }
    Ok(diff)
}

impl FileDiff {
    /// Text of both versions, or a notice for binary or very large content. Has no hunks.
    pub fn from_bytes(old: Vec<u8>, new: Vec<u8>) -> FileDiff {
        if old.len() > MAX_BYTES || new.len() > MAX_BYTES {
            return notice(Notice::TooLarge);
        }
        if [&old, &new].iter().any(|b| b.iter().take(8000).any(|&c| c == 0)) {
            return notice(Notice::Binary);
        }
        let text = |bytes: &[u8]| String::from_utf8_lossy(bytes).replace("\r\n", "\n");
        FileDiff { old: text(&old), new: text(&new), hunks: Vec::new(), notice: None }
    }
}

fn notice(n: Notice) -> FileDiff {
    FileDiff { notice: Some(n), ..FileDiff::default() }
}

fn blob(worktree: &Path, spec: &str) -> Option<Vec<u8>> {
    run_git(worktree, Mode::Read, &["cat-file", "blob", spec], None).ok()
}

/// The HEAD name of a file that was renamed in the index.
fn renamed_from(worktree: &Path, path: &str) -> Result<Option<String>, AppError> {
    if blob(worktree, &format!("HEAD:{path}")).is_some() {
        return Ok(None);
    }
    let args = ["diff", "--cached", "--no-ext-diff", "--name-status", "-z", "-M"];
    // an unborn branch has no HEAD to compare with
    let out = run_git(worktree, Mode::Read, &args, None).unwrap_or_default();
    let text = String::from_utf8_lossy(&out);
    let mut fields = text.split('\0');
    while let Some(status) = fields.next() {
        let Some(first) = fields.next() else { break };
        if status.starts_with(['R', 'C']) {
            if fields.next() == Some(path) {
                return Ok(Some(first.to_string()));
            }
        }
    }
    Ok(None)
}

/// The patch header of a file and each hunk with its raw bytes, as `git apply` needs them.
///
/// Returns no hunks for untracked files and renames, which can only be staged whole.
pub(crate) fn raw_hunks(worktree: &Path, path: &str, side: Side) -> Result<(Vec<u8>, Vec<(Hunk, Vec<u8>)>), AppError> {
    if side == Side::Staged && renamed_from(worktree, path)?.is_some() {
        return Ok((Vec::new(), Vec::new()));
    }
    let mut args = vec![
        "diff", "--no-ext-diff", "--no-textconv", "--no-color", "-U3",
        "--src-prefix=a/", "--dst-prefix=b/",
    ];
    if side == Side::Staged {
        args.push("--cached");
    }
    args.extend(["--", path]);
    let patch = run_git(worktree, Mode::Read, &args, None)?;

    let mut header = Vec::new();
    let mut hunks: Vec<(Hunk, Vec<u8>)> = Vec::new();
    for line in patch.split_inclusive(|&c| c == b'\n') {
        if line.starts_with(b"@@ ") {
            hunks.push((parse_range(&String::from_utf8_lossy(line)), line.to_vec()));
        } else if let Some((_, body)) = hunks.last_mut() {
            body.extend_from_slice(line);
        } else {
            header.extend_from_slice(line);
        }
    }
    // a combined diff of a conflicted file cannot be applied
    if header.starts_with(b"diff --cc") {
        hunks.clear();
    }
    for (hunk, body) in &mut hunks {
        let mut hasher = DefaultHasher::new();
        body.hash(&mut hasher);
        hunk.id = format!("{:016x}", hasher.finish());
    }
    Ok((header, hunks))
}

/// Reads `@@ -a,b +c,d @@`; a missing count means 1.
fn parse_range(line: &str) -> Hunk {
    let pair = |text: &str| {
        let (start, count) = text[1..].split_once(',').unwrap_or((&text[1..], "1"));
        (start.parse().unwrap_or(0), count.parse().unwrap_or(0))
    };
    let mut parts = line.split(' ').skip(1);
    let (old_start, old_lines) = pair(parts.next().unwrap_or("-0"));
    let (new_start, new_lines) = pair(parts.next().unwrap_or("+0"));
    Hunk { id: String::new(), old_start, old_lines, new_start, new_lines }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;

    fn twenty_lines(a: &str, b: &str) -> Vec<u8> {
        (1..=20)
            .map(|i| match i {
                2 => a.to_string(),
                18 => b.to_string(),
                _ => format!("line{i}"),
            })
            .collect::<Vec<_>>()
            .join("\n")
            .into_bytes()
    }

    fn base() -> TempRepo {
        let repo = TempRepo::new();
        repo.write("a.txt", &twenty_lines("line2", "line18"));
        repo.commit_all("init");
        repo
    }

    #[test]
    fn unstaged_old_is_index_new_is_disk() {
        let repo = base();
        repo.write("a.txt", b"staged\n");
        repo.git(&["add", "a.txt"]);
        repo.write("a.txt", b"disk\r\n");
        let d = file_diff(repo.path(), "a.txt", Side::Unstaged).unwrap();
        assert_eq!((d.old.as_str(), d.new.as_str()), ("staged\n", "disk\n"));
    }

    #[test]
    fn staged_old_is_head() {
        let repo = base();
        repo.write("a.txt", b"staged\n");
        repo.git(&["add", "a.txt"]);
        let d = file_diff(repo.path(), "a.txt", Side::Staged).unwrap();
        assert!(d.old.starts_with("line1\n"));
        assert_eq!(d.new, "staged\n");
        assert_eq!(d.hunks.len(), 1);
    }

    #[test]
    fn staged_rename_reads_the_old_name() {
        let repo = base();
        repo.git(&["mv", "a.txt", "b.txt"]);
        let d = file_diff(repo.path(), "b.txt", Side::Staged).unwrap();
        assert!(d.old.starts_with("line1\n"));
        assert!(d.hunks.is_empty());
    }

    #[test]
    fn untracked_has_empty_old_and_no_hunks() {
        let repo = base();
        repo.write("n.txt", b"new\n");
        let d = file_diff(repo.path(), "n.txt", Side::Unstaged).unwrap();
        assert_eq!((d.old.as_str(), d.new.as_str()), ("", "new\n"));
        assert!(d.hunks.is_empty());
    }

    #[test]
    fn two_separate_edits_give_two_hunks() {
        let repo = base();
        repo.write("a.txt", &twenty_lines("changed2", "changed18"));
        let d = file_diff(repo.path(), "a.txt", Side::Unstaged).unwrap();
        assert_eq!(d.hunks.len(), 2);
        assert_ne!(d.hunks[0].id, d.hunks[1].id);
        assert_eq!(d.hunks[0].new_start, 1);
    }

    #[test]
    fn binary_and_large_give_notice() {
        let repo = base();
        repo.write("bin", b"a\0b");
        repo.write("big", &vec![b'a'; 1_200_000]);
        assert_eq!(file_diff(repo.path(), "bin", Side::Unstaged).unwrap().notice, Some(Notice::Binary));
        assert_eq!(file_diff(repo.path(), "big", Side::Unstaged).unwrap().notice, Some(Notice::TooLarge));
    }
}
