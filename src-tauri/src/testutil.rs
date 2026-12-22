//! Throwaway git repositories for tests.

use std::path::{Path, PathBuf};
use std::process::Command;

/// A repository in a temporary folder that is removed when dropped.
pub struct TempRepo {
    _dir: tempfile::TempDir,
    root: PathBuf,
}

impl TempRepo {
    /// An empty repository on branch `main` with a local identity.
    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("repo");
        std::fs::create_dir(&root).unwrap();
        let repo = TempRepo { _dir: dir, root };
        repo.git(&["init", "-q", "-b", "main"]);
        repo.git(&["config", "user.name", "Test"]);
        repo.git(&["config", "user.email", "test@example.invalid"]);
        repo.git(&["config", "core.autocrlf", "false"]);
        repo.git(&["config", "commit.gpgsign", "false"]);
        repo
    }

    /// The repository folder.
    pub fn path(&self) -> &Path {
        &self.root
    }

    /// Writes a file, creating parent folders.
    pub fn write(&self, rel: &str, bytes: &[u8]) {
        let file = self.root.join(rel);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, bytes).unwrap();
    }

    /// Runs git in the repository and returns stdout; panics when git fails.
    pub fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git").current_dir(&self.root).args(args).output().unwrap();
        assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8_lossy(&out.stdout).into_owned()
    }

    /// Runs git and returns whether it succeeded, without panicking.
    pub fn git_ok(&self, args: &[&str]) -> bool {
        Command::new("git").current_dir(&self.root).args(args).output().unwrap().status.success()
    }

    /// Creates a bare repository next to this one, adds it as `origin` and pushes `main`.
    pub fn add_origin(&self) -> PathBuf {
        let bare = self.root.parent().unwrap().join("origin.git");
        let out = Command::new("git").args(["init", "-q", "--bare", "-b", "main"]).arg(&bare).output().unwrap();
        assert!(out.status.success());
        self.git(&["remote", "add", "origin", bare.to_str().unwrap()]);
        self.git(&["push", "-q", "-u", "origin", "main"]);
        bare
    }

    /// Clones `bare` into a sibling folder named `name`, with a local identity.
    pub fn clone_of(&self, bare: &Path, name: &str) -> TempRepo {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join(name);
        let out = Command::new("git").args(["clone", "-q"]).arg(bare).arg(&root).output().unwrap();
        assert!(out.status.success());
        let repo = TempRepo { _dir: dir, root };
        repo.git(&["config", "user.name", "Other"]);
        repo.git(&["config", "user.email", "other@example.invalid"]);
        repo.git(&["config", "core.autocrlf", "false"]);
        repo
    }

    /// Reads a file from the worktree.
    pub fn read(&self, rel: &str) -> Vec<u8> {
        std::fs::read(self.root.join(rel)).unwrap()
    }

    /// Stages everything and commits.
    pub fn commit_all(&self, msg: &str) {
        self.git(&["add", "-A"]);
        self.git(&["commit", "-q", "-m", msg]);
    }
}
