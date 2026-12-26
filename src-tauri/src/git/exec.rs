//! Runs the installed git program.

use crate::error::AppError;
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Longest a read may run.
pub const READ_TIMEOUT: Duration = Duration::from_secs(120);
/// Longest a change may run; commit and push hooks can take minutes.
const WRITE_TIMEOUT: Duration = Duration::from_secs(30 * 60);

/// Whether a command only reads or may change the repository.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mode {
    Read,
    Write,
}

/// Makes git read its paths from stdin, each ended by a NUL byte: thousands of paths do not fit on a Windows command line.
pub const PATHS_ON_STDIN: [&str; 2] = ["--pathspec-from-file=-", "--pathspec-file-nul"];

/// Starts a command without flashing a console window on Windows.
pub fn hidden_command(program: &str) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

/// Runs a prepared command, feeding `stdin`, and returns exit code, stdout and stderr.
///
/// After `timeout` the command and every program it started are stopped (`Timeout`).
pub fn run_command(mut cmd: Command, stdin: Option<&[u8]>, timeout: Duration) -> Result<(i32, Vec<u8>, String), AppError> {
    cmd.stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let program = cmd.get_program().to_string_lossy().into_owned();
    let mut child = cmd.spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => AppError::Missing(program),
        _ => AppError::Refused(e.to_string()),
    })?;

    // pipes are drained on threads so a large output cannot block the child
    if let (Some(mut pipe), Some(bytes)) = (child.stdin.take(), stdin.map(<[u8]>::to_vec)) {
        std::thread::spawn(move || pipe.write_all(&bytes));
    }
    let out = drain(child.stdout.take());
    let err = drain(child.stderr.take());

    let start = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if start.elapsed() > timeout {
            // hooks, ssh and credential helpers run as children of git and would outlive it
            #[cfg(windows)]
            let _ = hidden_command("taskkill")
                .args(["/PID", &child.id().to_string(), "/T", "/F"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
            let _ = child.kill();
            #[cfg(windows)]
            let _ = (out.join(), err.join());
            return Err(AppError::Timeout);
        }
        std::thread::sleep(Duration::from_millis(5));
    };
    let stdout = out.join().unwrap_or_default();
    let stderr = String::from_utf8_lossy(&err.join().unwrap_or_default()).into_owned();
    Ok((status.code().unwrap_or(-1), stdout, stderr))
}

/// Reads a child pipe to the end on its own thread.
fn drain(pipe: Option<impl Read + Send + 'static>) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut pipe) = pipe {
            let _ = pipe.read_to_end(&mut buf);
        }
        buf
    })
}

/// Runs git in `cwd` and returns stdout.
///
/// Read mode takes no optional locks, so agents working in the same folder are not blocked.
/// Errors: `NotARepo`, `Missing`, `Timeout`, or `Git` with git's own message.
pub fn run_git(cwd: &Path, mode: Mode, args: &[&str], stdin: Option<&[u8]>) -> Result<Vec<u8>, AppError> {
    run_git_both(cwd, mode, args, stdin).map(|(stdout, _)| stdout)
}

/// Like `run_git`, but also returns what git wrote on stderr (where it reports progress and results).
pub fn run_git_both(cwd: &Path, mode: Mode, args: &[&str], stdin: Option<&[u8]>) -> Result<(Vec<u8>, String), AppError> {
    let mut cmd = hidden_command("git");
    cmd.current_dir(cwd)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .args(["-c", "core.quotepath=false"]);
    // file names after "--" or on stdin are taken literally; other commands keep it off because
    // git passes it on to its helpers, which breaks the magic paths `stash -u` uses
    if args.contains(&"--") || args.contains(&PATHS_ON_STDIN[0]) {
        cmd.arg("--literal-pathspecs");
    }
    if mode == Mode::Read {
        cmd.args(["--no-optional-locks", "-c", "core.fsmonitor=false"]);
    }
    cmd.args(args);
    let (code, stdout, stderr) = run_command(cmd, stdin, if mode == Mode::Read { READ_TIMEOUT } else { WRITE_TIMEOUT })?;
    if code == 0 {
        Ok((stdout, stderr))
    } else if stderr.contains("not a git repository") {
        Err(AppError::NotARepo)
    } else {
        Err(AppError::Git { args: args.join(" "), stderr, code })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;

    #[cfg(windows)]
    #[test]
    fn timeout_stops_the_whole_process_tree() {
        // ping runs as a grandchild and keeps the output pipe open while it lives
        let mut cmd = hidden_command("cmd");
        cmd.args(["/c", "ping -n 30 127.0.0.1"]);
        let start = Instant::now();
        assert!(matches!(run_command(cmd, None, Duration::from_millis(500)), Err(AppError::Timeout)));
        assert!(start.elapsed() < Duration::from_secs(10), "took {:?}", start.elapsed());
    }

    #[test]
    fn read_mode_returns_stdout() {
        let repo = TempRepo::new();
        let out = run_git(repo.path(), Mode::Read, &["rev-parse", "--is-inside-work-tree"], None).unwrap();
        assert_eq!(out, b"true\n");
    }

    #[test]
    fn failure_carries_stderr_and_code() {
        let repo = TempRepo::new();
        match run_git(repo.path(), Mode::Read, &["rev-parse", "--verify", "nope"], None) {
            Err(AppError::Git { stderr, code, .. }) => {
                assert_ne!(code, 0);
                assert!(!stderr.is_empty());
            }
            other => panic!("expected a git error, got {other:?}"),
        }
    }

    #[test]
    fn not_a_repo() {
        let dir = tempfile::tempdir().unwrap();
        let result = run_git(dir.path(), Mode::Read, &["status"], None);
        assert!(matches!(result, Err(AppError::NotARepo)), "got {result:?}");
    }

    #[test]
    fn stdin_is_passed_through() {
        let repo = TempRepo::new();
        let out = run_git(repo.path(), Mode::Read, &["hash-object", "--stdin"], Some(b"hello\n")).unwrap();
        assert_eq!(out, b"ce013625030ba8dba906f756967f9e9ca394464a\n");
    }
}
