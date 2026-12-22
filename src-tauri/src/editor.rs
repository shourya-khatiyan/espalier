//! Opening files in the user's editor, and reading the folder given on the command line.

use crate::error::AppError;
use crate::git::exec::hidden_command;
use crate::git::repo::check_in_repo;
use std::path::{Path, PathBuf};

/// Editor commands found on PATH, as templates where `{file}` is the file to open.
pub fn detect_editors() -> Vec<String> {
    let known = [
        ("code", "code -g {file}"),
        ("cursor", "cursor -g {file}"),
        ("windsurf", "windsurf -g {file}"),
        ("zed", "zed {file}"),
        ("subl", "subl {file}"),
        ("notepad++", "notepad++ {file}"),
        ("notepad", "notepad {file}"),
    ];
    known.iter().filter(|(name, _)| find_program(name).is_some()).map(|(_, t)| t.to_string()).collect()
}

/// Finds a program on PATH, trying the Windows program extensions.
fn find_program(name: &str) -> Option<PathBuf> {
    let direct = Path::new(name);
    if direct.components().count() > 1 {
        return direct.is_file().then(|| direct.to_path_buf());
    }
    let exts: &[&str] = if cfg!(windows) { &[".exe", ".cmd", ".bat", ".com", ""] } else { &[""] };
    std::env::split_paths(&std::env::var_os("PATH")?)
        .flat_map(|dir| exts.iter().map(move |ext| dir.join(format!("{name}{ext}"))))
        .find(|p| p.is_file())
}

/// Splits a template into program and arguments; `{file}` becomes `file` as one argument.
///
/// Double quotes group words, so a program path with spaces can be quoted. No shell is involved.
pub fn argv(template: &str, file: &str) -> Result<Vec<String>, AppError> {
    let mut words = Vec::new();
    let mut word = String::new();
    let (mut quoted, mut started) = (false, false);
    for c in template.chars() {
        match c {
            '"' => (quoted, started) = (!quoted, true),
            c if c.is_whitespace() && !quoted => {
                if started {
                    words.push(std::mem::take(&mut word));
                    started = false;
                }
            }
            c => {
                word.push(c);
                started = true;
            }
        }
    }
    if quoted {
        return Err(AppError::Refused("The editor command has an unclosed quote.".into()));
    }
    if started {
        words.push(word);
    }
    if words.is_empty() {
        return Err(AppError::Refused("Set an editor command first.".into()));
    }
    if !words.iter().skip(1).any(|w| w.contains("{file}")) {
        words.push("{file}".into());
    }
    Ok(words.into_iter().enumerate().map(|(i, w)| if i == 0 { w } else { w.replace("{file}", file) }).collect())
}

/// Opens a file of the worktree (or the worktree itself when `path` is empty) with the template.
pub fn open_in_editor(worktree: &Path, path: &str, template: &str) -> Result<(), AppError> {
    let target = if path.is_empty() { worktree.to_path_buf() } else { check_in_repo(worktree, path)? };
    let args = argv(template, &target.to_string_lossy())?;
    let program = find_program(&args[0]).ok_or_else(|| AppError::Missing(args[0].clone()))?;
    hidden_command(&program.to_string_lossy())
        .args(&args[1..])
        .current_dir(worktree)
        .spawn()
        .map(drop)
        // the standard library refuses arguments it cannot pass safely to a .cmd file
        .map_err(|e| AppError::Refused(format!("Could not start the editor: {e}")))
}

/// The folder named on the command line, made absolute against the caller's folder.
pub fn folder_arg(args: &[String], cwd: &Path) -> Option<PathBuf> {
    let arg = args.iter().skip(1).find(|a| !a.starts_with('-'))?;
    let path = cwd.join(arg);
    // "." and ".." are folded so the card shows a clean path
    let mut clean = PathBuf::new();
    for part in path.components() {
        match part {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => {
                clean.pop();
            }
            other => clean.push(other),
        }
    }
    Some(clean)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_with_spaces_stays_one_argument() {
        assert_eq!(argv("code -g {file}", "C:/a b/c.txt").unwrap(), ["code", "-g", "C:/a b/c.txt"]);
        assert_eq!(argv("subl", "x y.txt").unwrap(), ["subl", "x y.txt"]);
        assert_eq!(argv("\"C:/Program Files/Zed/zed.exe\" {file}", "f").unwrap(), ["C:/Program Files/Zed/zed.exe", "f"]);
        assert_eq!(argv("idea --line 1 {file}:1", "a.rs").unwrap(), ["idea", "--line", "1", "a.rs:1"]);
    }

    #[test]
    fn shell_characters_are_literal() {
        assert_eq!(argv("code {file}", "a&b|c\"d.txt").unwrap(), ["code", "a&b|c\"d.txt"]);
        assert!(argv("   ", "a").is_err());
        assert!(argv("\"unclosed {file}", "a").is_err());
    }

    #[test]
    fn relative_folder_resolves_against_caller_cwd() {
        let cwd = Path::new("/work");
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(folder_arg(&args(&["espalier", "repo"]), cwd), Some(PathBuf::from("/work/repo")));
        assert_eq!(folder_arg(&args(&["espalier", "--flag", "/abs"]), cwd), Some(PathBuf::from("/abs")));
        assert_eq!(folder_arg(&args(&["espalier", "."]), cwd), Some(PathBuf::from("/work")));
        assert_eq!(folder_arg(&args(&["espalier"]), cwd), None);
    }

    #[test]
    fn opening_outside_the_worktree_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        assert!(matches!(open_in_editor(dir.path(), "../x", "code {file}"), Err(AppError::Refused(_))));
    }
}
