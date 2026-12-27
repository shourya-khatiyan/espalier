//! Finding repositories and their worktrees.

use crate::error::AppError;
use crate::git::exec::{run_git, Mode};
use serde::Serialize;
use std::path::{Component, Path, PathBuf};

/// One checked-out folder of a repository.
#[derive(Serialize, Debug, Clone)]
pub struct Worktree {
    pub path: String,
    pub branch: Option<String>,
    pub head: String,
    pub is_main: bool,
    pub locked: bool,
    pub missing: bool,
}

/// A repository and all of its worktrees. `id` is the shared git folder.
#[derive(Serialize, Debug, Clone)]
pub struct RepoInfo {
    pub id: String,
    pub name: String,
    pub worktrees: Vec<Worktree>,
}

/// Describes the repository that contains `path`.
pub fn open_repo(path: &Path) -> Result<RepoInfo, AppError> {
    if !path.is_dir() {
        return Err(AppError::Refused(format!("folder not found: {}", path.display())));
    }
    let common = run_git(path, Mode::Read, &["rev-parse", "--path-format=absolute", "--git-common-dir"], None)?;
    let id = canonical(Path::new(String::from_utf8_lossy(&common).trim()));
    let list = run_git(path, Mode::Read, &["worktree", "list", "--porcelain", "-z"], None)?;
    let worktrees = parse_worktrees(&String::from_utf8_lossy(&list));
    let name = worktrees
        .first()
        .and_then(|w| Path::new(&w.path).file_name())
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "repository".into());
    Ok(RepoInfo { id, name, worktrees })
}

/// Canonical path as a plain string, without the Windows `\\?\` prefix.
pub fn canonical(path: &Path) -> String {
    let full = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let text = full.to_string_lossy();
    text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
}

/// Parses `git worktree list --porcelain -z`; records end with an empty field.
fn parse_worktrees(text: &str) -> Vec<Worktree> {
    let mut out = Vec::new();
    for record in text.split("\0\0") {
        let mut w = Worktree {
            path: String::new(),
            branch: None,
            head: String::new(),
            is_main: out.is_empty(),
            locked: false,
            missing: false,
        };
        let mut bare = false;
        for field in record.split('\0') {
            let (key, value) = field.split_once(' ').unwrap_or((field, ""));
            match key {
                "worktree" => w.path = value.to_string(),
                "HEAD" => w.head = value.to_string(),
                "branch" => w.branch = Some(value.trim_start_matches("refs/heads/").to_string()),
                "locked" => w.locked = true,
                "bare" => bare = true,
                _ => {}
            }
        }
        if !w.path.is_empty() && !bare {
            w.missing = !Path::new(&w.path).is_dir();
            out.push(w);
        }
    }
    out
}

/// Repositories in `folder` and its direct children, one entry per repository.
pub fn scan_folder(folder: &Path) -> Vec<RepoInfo> {
    let mut candidates = vec![folder.to_path_buf()];
    if let Ok(entries) = std::fs::read_dir(folder) {
        candidates.extend(entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()));
    }
    candidates.sort();
    let mut repos: Vec<RepoInfo> = Vec::new();
    for dir in candidates.iter().filter(|d| d.join(".git").exists()) {
        if let Ok(info) = open_repo(dir) {
            if !repos.iter().any(|r| r.id == info.id) {
                repos.push(info);
            }
        }
    }
    repos
}

/// Joins a repo-relative path to the worktree, refusing anything that leaves it.
pub fn check_in_repo(worktree: &Path, rel: &str) -> Result<PathBuf, AppError> {
    let refuse = || AppError::Refused(format!("path is outside the worktree: {rel}"));
    let path = Path::new(rel);
    let inside = !rel.is_empty()
        && path.components().all(|c| matches!(c, Component::Normal(_)))
        && !path.components().next().is_some_and(|c| c.as_os_str().eq_ignore_ascii_case(".git"));
    if !inside {
        return Err(refuse());
    }
    let full = worktree.join(path);
    // a linked folder inside the repo must not lead somewhere else
    let parent = full.ancestors().skip(1).find(|p| p.exists()).ok_or_else(refuse)?;
    if !Path::new(&canonical(parent)).starts_with(canonical(worktree)) {
        return Err(refuse());
    }
    Ok(full)
}

/// A local branch and the worktree that has it checked out, if any.
#[derive(Serialize, Debug, Clone)]
pub struct Branch {
    pub name: String,
    pub checked_out_at: Option<String>,
}

/// Everything the worktree card shows about one worktree.
#[derive(Serialize, Debug, Clone)]
pub struct WorktreeSummary {
    pub worktree: Worktree,
    pub changed: u32,
    pub ahead: u32,
    pub behind: u32,
    pub last_commit: String,
}

/// Local branches of the repository containing `repo`.
pub fn branches(repo: &Path) -> Result<Vec<Branch>, AppError> {
    let out = run_git(
        repo,
        Mode::Read,
        &["for-each-ref", "--format=%(refname:short)%00%(worktreepath)", "refs/heads"],
        None,
    )?;
    Ok(String::from_utf8_lossy(&out)
        .lines()
        .filter_map(|line| {
            let (name, at) = line.split_once('\0')?;
            Some(Branch { name: name.to_string(), checked_out_at: (!at.is_empty()).then(|| at.to_string()) })
        })
        .collect())
}

/// Adds a worktree at `path`. With `create_from`, makes `branch` from that start point first.
pub fn create_worktree(repo: &Path, path: &Path, branch: &str, create_from: Option<&str>) -> Result<(), AppError> {
    if std::fs::read_dir(path).is_ok_and(|mut d| d.next().is_some()) {
        return Err(AppError::Refused(format!("{} already exists and is not empty.", path.display())));
    }
    let target = path.to_string_lossy();
    let args: Vec<&str> = match create_from {
        Some(start) => vec!["worktree", "add", "-b", branch, "--", &target, start],
        None => vec!["worktree", "add", "--", &target, branch],
    };
    run_git(repo, Mode::Write, &args, None).map(drop)
}

/// Removes the linked worktree at `path`, keeping its branch. Refuses the main folder, and a
/// worktree with uncommitted or untracked changes (git would lose them).
pub fn remove_worktree(repo: &Path, path: &Path) -> Result<(), AppError> {
    let info = open_repo(repo)?;
    let want = canonical(path);
    let Some(w) = info.worktrees.iter().find(|w| canonical(Path::new(&w.path)).eq_ignore_ascii_case(&want)) else {
        return Err(AppError::Refused(format!("{} is not a worktree of this repository.", path.display())));
    };
    if w.is_main {
        return Err(AppError::Refused("The main folder cannot be deleted; only linked worktrees can.".into()));
    }
    if !w.missing {
        let status = run_git(path, Mode::Read, &["status", "--porcelain", "--untracked-files=all"], None)?;
        let count = String::from_utf8_lossy(&status).lines().count();
        if count > 0 {
            return Err(AppError::Refused(format!(
                "It has {count} uncommitted or untracked file{}. Commit, stash or discard them first.",
                if count == 1 { "" } else { "s" }
            )));
        }
    }
    let target = w.path.clone();
    run_git(repo, Mode::Write, &["worktree", "remove", "--", &target], None).map(drop)
}

/// Refuses names git would not accept as a branch, including ones that look like options.
pub fn check_branch(repo: &Path, name: &str) -> Result<(), AppError> {
    if name.is_empty() || name.starts_with('-') || run_git(repo, Mode::Read, &["check-ref-format", "--branch", name], None).is_err() {
        return Err(AppError::Refused(format!("not a branch name: {name}")));
    }
    Ok(())
}

/// Makes a branch at the current commit, and switches to it when `switch_to` is set.
pub fn create_branch(worktree: &Path, name: &str, switch_to: bool) -> Result<(), AppError> {
    check_branch(worktree, name)?;
    let args: &[&str] = if switch_to { &["switch", "-c", name] } else { &["branch", "--", name] };
    run_git(worktree, Mode::Write, args, None).map(drop)
}

/// Adds one file to the worktree's top `.gitignore`, unless that exact line is already there.
/// Pattern characters in the name are escaped so only this file matches.
pub fn add_to_gitignore(worktree: &Path, rel: &str) -> Result<(), AppError> {
    check_in_repo(worktree, rel)?;
    // a newline in the name would add a second, unintended pattern
    if rel.chars().any(char::is_control) {
        return Err(AppError::Refused("This file name cannot be added to .gitignore.".into()));
    }
    let mut line = String::from("/");
    for c in rel.replace('\\', "/").chars() {
        if matches!(c, '*' | '?' | '[' | '\\') {
            line.push('\\');
        }
        line.push(c);
    }
    if line.ends_with(' ') {
        line.insert(line.len() - 1, '\\');
    }
    let file = worktree.join(".gitignore");
    // never write through a link that could point outside the worktree
    if std::fs::symlink_metadata(&file).is_ok_and(|m| !m.file_type().is_file()) {
        return Err(AppError::Refused(".gitignore is not a plain file, so it was left alone.".into()));
    }
    let old = match std::fs::read_to_string(&file) {
        Ok(s) => s,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.into()),
    };
    if old.lines().any(|l| l == line) {
        return Ok(());
    }
    let sep = if old.is_empty() || old.ends_with('\n') { "" } else { "\n" };
    std::fs::write(&file, format!("{old}{sep}{line}\n"))?;
    Ok(())
}

/// Switches a worktree to another branch. Git refuses if local edits would be lost.
pub fn switch_branch(worktree: &Path, branch: &str) -> Result<(), AppError> {
    run_git(worktree, Mode::Write, &["switch", "--no-guess", "--", branch], None).map(drop)
}

/// Summaries of every worktree of the repository.
pub fn summaries(repo: &Path) -> Result<Vec<WorktreeSummary>, AppError> {
    let info = open_repo(repo)?;
    Ok(info
        .worktrees
        .into_iter()
        .map(|worktree| {
            let path = PathBuf::from(&worktree.path);
            let (mut changed, mut ahead, mut behind, mut last_commit) = (0, 0, 0, String::new());
            if !worktree.missing {
                if let Ok(s) = crate::git::status::status_without_counts(&path) {
                    let mut paths: Vec<&String> = s.conflicts.iter().chain(&s.staged).chain(&s.changes).map(|f| &f.path).collect();
                    paths.sort();
                    paths.dedup();
                    (changed, ahead, behind) = (paths.len() as u32, s.ahead, s.behind);
                }
                if let Ok(out) = run_git(&path, Mode::Read, &["log", "-1", "--format=%s"], None) {
                    last_commit = String::from_utf8_lossy(&out).trim().to_string();
                }
            }
            WorktreeSummary { worktree, changed, ahead, behind, last_commit }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;

    fn repo_with_worktree() -> (TempRepo, PathBuf) {
        let repo = TempRepo::new();
        repo.write("a.txt", b"a\n");
        repo.commit_all("init");
        let linked = repo.path().parent().unwrap().join("linked");
        repo.git(&["worktree", "add", "-q", "-b", "side", linked.to_str().unwrap()]);
        (repo, linked)
    }

    #[test]
    fn lists_main_and_linked_worktree() {
        let (repo, linked) = repo_with_worktree();
        let info = open_repo(&linked).unwrap();
        assert_eq!(info.name, "repo");
        assert_eq!(info.worktrees.len(), 2);
        assert_eq!(info.worktrees.iter().filter(|w| w.is_main).count(), 1);
        assert_eq!(info.worktrees[1].branch.as_deref(), Some("side"));
        assert_eq!(open_repo(repo.path()).unwrap().id, info.id);
    }

    #[test]
    fn scan_merges_worktrees_of_one_repo() {
        let (repo, _linked) = repo_with_worktree();
        assert_eq!(scan_folder(repo.path().parent().unwrap()).len(), 1);
    }

    #[test]
    fn create_with_new_branch() {
        let (repo, _linked) = repo_with_worktree();
        let path = repo.path().parent().unwrap().join("wt-new");
        create_worktree(repo.path(), &path, "fresh", Some("main")).unwrap();
        let info = open_repo(repo.path()).unwrap();
        assert!(info.worktrees.iter().any(|w| w.branch.as_deref() == Some("fresh")));
        let b = branches(repo.path()).unwrap();
        let fresh = b.iter().find(|b| b.name == "fresh").unwrap();
        assert!(fresh.checked_out_at.is_some());
    }

    #[test]
    fn branch_checked_out_elsewhere_refused() {
        let (repo, _linked) = repo_with_worktree();
        let path = repo.path().parent().unwrap().join("wt-dup");
        assert!(create_worktree(repo.path(), &path, "side", None).is_err());
        assert!(switch_branch(repo.path(), "side").is_err());
    }

    #[test]
    fn switch_keeps_local_edits_or_fails() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"a\n");
        repo.commit_all("init");
        repo.git(&["branch", "other"]);
        repo.write("a.txt", b"edit\n");
        switch_branch(repo.path(), "other").unwrap();
        assert_eq!(repo.read("a.txt"), b"edit\n");
        repo.git(&["switch", "-q", "-f", "main"]);
        repo.write("a.txt", b"main2\n");
        repo.commit_all("main2");
        repo.write("a.txt", b"local\n");
        assert!(switch_branch(repo.path(), "other").is_err());
        assert_eq!(repo.read("a.txt"), b"local\n");
    }

    #[test]
    fn remove_worktree_keeps_the_branch_and_refuses_main_or_dirty() {
        let (repo, linked) = repo_with_worktree();
        assert!(matches!(remove_worktree(repo.path(), repo.path()), Err(AppError::Refused(_))));
        std::fs::write(linked.join("new.txt"), b"x").unwrap();
        let Err(AppError::Refused(why)) = remove_worktree(repo.path(), &linked) else { panic!("dirty worktree removed") };
        assert!(why.contains("uncommitted"), "{why}");
        assert!(linked.join("new.txt").exists());
        std::fs::remove_file(linked.join("new.txt")).unwrap();
        remove_worktree(repo.path(), &linked).unwrap();
        assert!(!linked.exists());
        assert!(repo.git_ok(&["rev-parse", "--verify", "-q", "refs/heads/side"]));
    }

    #[test]
    fn existing_folder_refused() {
        let (repo, _linked) = repo_with_worktree();
        let path = repo.path().parent().unwrap().join("taken");
        std::fs::create_dir(&path).unwrap();
        std::fs::write(path.join("x"), b"x").unwrap();
        assert!(matches!(create_worktree(repo.path(), &path, "n", Some("main")), Err(AppError::Refused(_))));
    }

    #[test]
    fn missing_worktree_is_flagged_and_summaries_count_changes() {
        let (repo, linked) = repo_with_worktree();
        repo.write("a.txt", b"changed\n");
        let s = summaries(repo.path()).unwrap();
        assert_eq!(s[0].changed, 1);
        assert_eq!(s[0].last_commit, "init");
        std::fs::remove_dir_all(&linked).unwrap();
        let s = summaries(repo.path()).unwrap();
        assert!(s[1].worktree.missing);
    }

    #[test]
    fn rejects_paths_outside_the_worktree() {
        let repo = TempRepo::new();
        for bad in ["../x", "a/../../x", "/etc/x", "", ".git/config"] {
            assert!(matches!(check_in_repo(repo.path(), bad), Err(AppError::Refused(_))), "{bad}");
        }
        // only Windows reads a drive letter as a place outside the worktree
        #[cfg(windows)]
        assert!(matches!(check_in_repo(repo.path(), "C:/Windows/x"), Err(AppError::Refused(_))));
        assert!(check_in_repo(repo.path(), "dir/a b.txt").is_ok());
    }

    fn one_commit() -> TempRepo {
        let repo = TempRepo::new();
        repo.write("a.txt", b"a\n");
        repo.commit_all("init");
        repo
    }

    #[test]
    fn create_branch_switches_when_asked() {
        let repo = one_commit();
        create_branch(repo.path(), "stay", false).unwrap();
        assert_eq!(repo.git(&["branch", "--show-current"]).trim(), "main");
        assert!(repo.git_ok(&["rev-parse", "--verify", "-q", "refs/heads/stay"]));
        create_branch(repo.path(), "feature/x", true).unwrap();
        assert_eq!(repo.git(&["branch", "--show-current"]).trim(), "feature/x");
    }

    #[test]
    fn create_branch_rejects_bad_names() {
        let repo = one_commit();
        for bad in ["a..b", "-x", "", "has space"] {
            assert!(matches!(create_branch(repo.path(), bad, false), Err(AppError::Refused(_))), "{bad}");
        }
    }

    #[test]
    fn add_to_gitignore_appends_once_and_keeps_newlines() {
        let repo = one_commit();
        repo.write(".gitignore", b"node_modules");
        add_to_gitignore(repo.path(), "out/x.log").unwrap();
        add_to_gitignore(repo.path(), "out/x.log").unwrap();
        add_to_gitignore(repo.path(), "a*[1].txt").unwrap();
        assert_eq!(repo.read(".gitignore"), b"node_modules\n/out/x.log\n/a\\*\\[1].txt\n");
        let fresh = one_commit();
        add_to_gitignore(fresh.path(), "x").unwrap();
        assert_eq!(fresh.read(".gitignore"), b"/x\n");
        assert!(add_to_gitignore(fresh.path(), "../x").is_err());
    }

    #[test]
    fn add_to_gitignore_refuses_control_characters_and_links() {
        let repo = one_commit();
        assert!(matches!(add_to_gitignore(repo.path(), "a\n!secret"), Err(AppError::Refused(_))));
        assert!(!repo.path().join(".gitignore").exists());
        let outside = repo.path().parent().unwrap().join("outside.txt");
        std::fs::write(&outside, b"keep\n").unwrap();
        #[cfg(windows)]
        let linked = std::os::windows::fs::symlink_file(&outside, repo.path().join(".gitignore")).is_ok();
        #[cfg(unix)]
        let linked = std::os::unix::fs::symlink(&outside, repo.path().join(".gitignore")).is_ok();
        if linked {
            assert!(matches!(add_to_gitignore(repo.path(), "x"), Err(AppError::Refused(_))));
            assert_eq!(std::fs::read(&outside).unwrap(), b"keep\n");
        }
    }
}

