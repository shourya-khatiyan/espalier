//! Shells inside cards. Each Changes card can run one shell in its worktree through a pseudo terminal,
//! so programs see a real terminal (colours, prompts, editors).
//!
//! Shell choice: on Windows Git Bash, else PowerShell, else Command Prompt. Elsewhere the user's `$SHELL`.

use crate::error::AppError;
use crate::git::exec::{run_git, Mode};
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::{Channel, InvokeResponseBody};

/// A program to start as the shell, with its arguments.
#[derive(Debug, Clone, PartialEq)]
pub struct Shell {
    pub program: PathBuf,
    pub args: Vec<String>,
}

/// Git Bash beside a git install: walks up from git's `--exec-path` (for example
/// `C:/Program Files/Git/mingw64/libexec/git-core`) to the folder that holds `bin/bash.exe`.
pub fn bash_near(exec_path: &Path) -> Option<PathBuf> {
    exec_path.ancestors().map(|dir| dir.join("bin").join("bash.exe")).find(|p| p.is_file())
}

/// The shell to start, chosen once per terminal.
pub fn pick_shell() -> Shell {
    #[cfg(windows)]
    {
        let exec = run_git(Path::new("."), Mode::Read, &["--exec-path"], None).ok();
        let bash = exec
            .map(|out| PathBuf::from(String::from_utf8_lossy(&out).trim()))
            .and_then(|p| bash_near(&p))
            .or_else(|| Some(PathBuf::from(r"C:\Program Files\Git\bin\bash.exe")).filter(|p| p.is_file()));
        if let Some(program) = bash {
            return Shell { program, args: vec!["--login".into(), "-i".into()] };
        }
        let system = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        let powershell = system.join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
        if powershell.is_file() {
            return Shell { program: powershell, args: vec!["-NoLogo".into()] };
        }
        let cmd = std::env::var_os("ComSpec").map(PathBuf::from).unwrap_or_else(|| system.join(r"System32\cmd.exe"));
        Shell { program: cmd, args: vec![] }
    }
    #[cfg(not(windows))]
    {
        let program = std::env::var_os("SHELL").map(PathBuf::from).filter(|p| p.is_file()).unwrap_or_else(|| PathBuf::from("/bin/sh"));
        Shell { program, args: vec!["-l".into()] }
    }
}

/// One running shell: the terminal's control end, its input, and a way to stop the process.
pub struct Session {
    master: Box<dyn MasterPty + Send>,
    input: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

impl Session {
    /// Starts `shell` in `cwd` on a terminal of `cols` x `rows`. A reader thread passes output to
    /// `on_output` as it arrives, then calls it once with `None` when the shell has ended.
    pub fn open(shell: &Shell, cwd: &Path, cols: u16, rows: u16, on_output: impl FnMut(Option<Vec<u8>>) + Send + 'static) -> Result<Session, AppError> {
        if !cwd.is_dir() {
            return Err(AppError::Refused(format!("Folder not found: {}", cwd.display())));
        }
        let pair = native_pty_system().openpty(size(cols, rows)).map_err(fail)?;
        let mut cmd = CommandBuilder::new(&shell.program);
        cmd.args(&shell.args);
        cmd.cwd(cwd);
        // tell programs they can use colours
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");
        let mut child = pair.slave.spawn_command(cmd).map_err(fail)?;
        // the shell holds its own end now; keeping ours open would stop end-of-output from arriving
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(fail)?;
        let input = pair.master.take_writer().map_err(fail)?;
        let killer = child.clone_killer();
        let on_output = Arc::new(Mutex::new(on_output));
        let ended = Arc::new(AtomicBool::new(false));
        // the end is reported once, by whichever notices first: the output closing or the process exiting
        let end = {
            let (on_output, ended) = (on_output.clone(), ended.clone());
            move || {
                if !ended.swap(true, Ordering::SeqCst) {
                    (on_output.lock().unwrap())(None);
                }
            }
        };
        let end_on_exit = end.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 16 * 1024];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) if !ended.load(Ordering::SeqCst) => (on_output.lock().unwrap())(Some(buf[..n].to_vec())),
                    Ok(_) => {}
                }
            }
            end();
        });
        // on Windows the output stays open after the shell exits, so watch the process too
        std::thread::spawn(move || {
            let _ = child.wait();
            end_on_exit();
        });
        Ok(Session { master: pair.master, input, killer })
    }

    /// Sends typed text or pasted text to the shell.
    pub fn write(&mut self, data: &[u8]) -> Result<(), AppError> {
        self.input.write_all(data)?;
        Ok(self.input.flush()?)
    }

    /// Tells the shell the terminal's new size.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), AppError> {
        self.master.resize(size(cols, rows)).map_err(|e| AppError::Refused(e.to_string()))
    }

    /// Ends the shell and every program it started in this terminal.
    pub fn kill(&mut self) {
        let _ = self.killer.kill();
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.kill();
    }
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { cols: cols.max(2), rows: rows.max(1), pixel_width: 0, pixel_height: 0 }
}

/// A failure to start the terminal, as a message for the user.
fn fail(e: impl std::fmt::Display) -> AppError {
    AppError::Refused(format!("Could not start the terminal: {e}"))
}

/// Output kept per terminal for replay, in bytes.
const KEEP: usize = 512 * 1024;

/// The last `cap` bytes a terminal printed, for replay when a window attaches again.
pub struct Ring {
    buf: std::collections::VecDeque<u8>,
    cap: usize,
}

impl Ring {
    /// An empty ring that keeps at most `cap` bytes.
    pub fn new(cap: usize) -> Self {
        Ring { buf: std::collections::VecDeque::with_capacity(cap.min(64 * 1024)), cap }
    }

    /// Adds output, dropping the oldest bytes beyond the cap.
    pub fn push(&mut self, bytes: &[u8]) {
        let bytes = &bytes[bytes.len().saturating_sub(self.cap)..];
        let over = (self.buf.len() + bytes.len()).saturating_sub(self.cap);
        self.buf.drain(..over);
        self.buf.extend(bytes);
    }

    /// A copy of the kept output, oldest first.
    pub fn snapshot(&self) -> Vec<u8> {
        self.buf.iter().copied().collect()
    }
}

/// Where a terminal's output goes: its replay ring and the window currently showing it.
struct Sink {
    ring: Ring,
    output: Channel<InvokeResponseBody>,
}

/// A running shell with the card it belongs to.
struct Entry {
    card: String,
    session: Session,
    sink: Arc<Mutex<Sink>>,
    ended: Arc<AtomicBool>,
}

/// A terminal a window is connected to: its id, and what it printed before (empty for a new shell).
#[derive(serde::Serialize, Debug)]
pub struct Opened {
    pub id: u32,
    pub replay: Vec<u8>,
}

/// Every open terminal, by id. Shells outlive the window: a rebuilt window attaches again by card id.
#[derive(Default)]
pub struct Terminals {
    next: AtomicU32,
    open: Mutex<HashMap<u32, Entry>>,
}

impl Terminals {
    /// Ends every shell; called when the app closes so no shell is left running.
    pub fn close_all(&self) {
        self.open.lock().unwrap().clear();
    }

    fn with<T>(&self, id: u32, f: impl FnOnce(&mut Session) -> Result<T, AppError>) -> Result<T, AppError> {
        let mut open = self.open.lock().unwrap();
        let entry = open.get_mut(&id).ok_or_else(|| AppError::Refused("This terminal has ended.".into()))?;
        f(&mut entry.session)
    }

    /// The id of card `card`'s running shell, if it has one.
    fn live(&self, card: &str) -> Option<u32> {
        self.open.lock().unwrap().iter().find(|(_, e)| e.card == card && !e.ended.load(Ordering::SeqCst)).map(|(id, _)| *id)
    }

    /// Starts `shell` in `cwd` for card `card`, sending its output to `output` (bytes, then an empty
    /// message when it ends), and returns its id with no replay. When the card already has a running
    /// shell, that one is attached to `output` instead and its recent output is returned for replay.
    pub fn open(&self, card: &str, shell: &Shell, cwd: &Path, cols: u16, rows: u16, output: Channel<InvokeResponseBody>) -> Result<Opened, AppError> {
        if let Some(id) = self.live(card) {
            return Ok(Opened { id, replay: self.attach(card, output)? });
        }
        let sink = Arc::new(Mutex::new(Sink { ring: Ring::new(KEEP), output }));
        let ended = Arc::new(AtomicBool::new(false));
        let (to, done) = (sink.clone(), ended.clone());
        let session = Session::open(shell, cwd, cols, rows, move |chunk| {
            let mut sink = to.lock().unwrap();
            match chunk {
                Some(bytes) => {
                    sink.ring.push(&bytes);
                    let _ = sink.output.send(InvokeResponseBody::Raw(bytes));
                }
                None => {
                    done.store(true, Ordering::SeqCst);
                    let _ = sink.output.send(InvokeResponseBody::Raw(Vec::new()));
                }
            }
        })?;
        let id = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let mut open = self.open.lock().unwrap();
        // this card's ended shells are done with
        open.retain(|_, e| e.card != card || !e.ended.load(Ordering::SeqCst));
        open.insert(id, Entry { card: card.to_string(), session, sink, ended });
        drop(open);
        Ok(Opened { id, replay: Vec::new() })
    }

    /// Sends card `card`'s future output to `output` and returns what it printed so far.
    /// Fails when the card has no running shell.
    pub fn attach(&self, card: &str, output: Channel<InvokeResponseBody>) -> Result<Vec<u8>, AppError> {
        let id = self.live(card).ok_or_else(|| AppError::Refused("This terminal has ended.".into()))?;
        let sink = self.open.lock().unwrap().get(&id).map(|e| e.sink.clone()).ok_or_else(|| AppError::Refused("This terminal has ended.".into()))?;
        let mut sink = sink.lock().unwrap();
        sink.output = output;
        Ok(sink.ring.snapshot())
    }

    /// Ends card `card`'s shell and its Changes spot shells. Ending one that already ended is fine.
    pub fn close(&self, card: &str) {
        // a repo group's Changes spot keeps one shell per worktree, as `card@worktree`
        let spot = format!("{card}@");
        self.open.lock().unwrap().retain(|_, e| e.card != card && !e.card.starts_with(&spot));
    }
}

/// Connects card `card_id` to its shell: re-attaches a running one (returning its recent output to
/// replay) or starts one in `worktree`. Output arrives on `output` as bytes, then an empty message when
/// the shell ends. One call does both, since a channel closes once the Rust side lets go of it.
#[tauri::command]
pub fn term_open(state: tauri::State<'_, Terminals>, card_id: String, worktree: String, cols: u16, rows: u16, output: Channel<InvokeResponseBody>) -> Result<Opened, AppError> {
    state.open(&card_id, &pick_shell(), Path::new(&worktree), cols, rows, output)
}

/// Sends text to terminal `id`.
#[tauri::command]
pub fn term_write(state: tauri::State<'_, Terminals>, id: u32, data: String) -> Result<(), AppError> {
    state.with(id, |s| s.write(data.as_bytes()))
}

/// Resizes terminal `id`.
#[tauri::command]
pub fn term_resize(state: tauri::State<'_, Terminals>, id: u32, cols: u16, rows: u16) -> Result<(), AppError> {
    state.with(id, |s| s.resize(cols, rows))
}

/// Ends card `card_id`'s shell, even one this window did not start. Ending one that already ended is fine.
#[tauri::command]
pub fn term_close(state: tauri::State<'_, Terminals>, card_id: String) {
    state.close(&card_id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;
    use std::sync::mpsc::channel;
    use std::time::{Duration, Instant};

    #[test]
    fn git_bash_is_found_above_git_exec_path() {
        let dir = TempRepo::new();
        let root = dir.path().join("Git");
        std::fs::create_dir_all(root.join("bin")).unwrap();
        std::fs::create_dir_all(root.join("mingw64/libexec/git-core")).unwrap();
        std::fs::write(root.join("bin/bash.exe"), b"").unwrap();
        assert_eq!(bash_near(&root.join("mingw64/libexec/git-core")), Some(root.join("bin").join("bash.exe")));
        assert_eq!(bash_near(&dir.path().join("elsewhere")), None);
    }

    #[test]
    fn ring_keeps_only_the_last_cap_bytes() {
        let mut ring = Ring::new(5);
        ring.push(b"abc");
        ring.push(b"defg");
        assert_eq!(ring.snapshot(), b"cdefg");
        ring.push(b"0123456789");
        assert_eq!(ring.snapshot(), b"56789");
    }

    /// A channel that forwards each message's bytes to a receiver.
    fn channel_into() -> (Channel<InvokeResponseBody>, std::sync::mpsc::Receiver<Vec<u8>>) {
        let (tx, rx) = channel();
        let ch = Channel::new(move |body| {
            if let InvokeResponseBody::Raw(bytes) = body {
                let _ = tx.send(bytes);
            }
            Ok(())
        });
        (ch, rx)
    }

    /// Waits until the received output contains `text`, answering the console's cursor question.
    fn wait_for(terms: &Terminals, id: u32, rx: &std::sync::mpsc::Receiver<Vec<u8>>, text: &str) -> String {
        let mut seen = Vec::new();
        let until = Instant::now() + Duration::from_secs(20);
        while !String::from_utf8_lossy(&seen).contains(text) {
            assert!(Instant::now() < until, "no {text:?} in: {}", String::from_utf8_lossy(&seen));
            if let Ok(chunk) = rx.recv_timeout(Duration::from_millis(200)) {
                if String::from_utf8_lossy(&chunk).contains("\x1b[6n") {
                    let _ = terms.with(id, |s| s.write(b"\x1b[1;1R"));
                }
                seen.extend(chunk);
            }
        }
        String::from_utf8_lossy(&seen).into_owned()
    }

    #[test]
    fn attach_replays_then_streams() {
        let repo = TempRepo::new();
        let terms = Terminals::default();
        let (first, rx1) = channel_into();
        let id = terms.open("card", &pick_shell(), repo.path(), 100, 30, first).unwrap().id;
        terms.with(id, |s| s.write(b"echo aa$((1+1))\r")).unwrap();
        wait_for(&terms, id, &rx1, "aa2");
        let (second, rx2) = channel_into();
        let replay = terms.attach("card", second).unwrap();
        assert!(String::from_utf8_lossy(&replay).contains("aa2"));
        while rx1.try_recv().is_ok() {}
        terms.with(id, |s| s.write(b"echo bb$((2+2))\r")).unwrap();
        wait_for(&terms, id, &rx2, "bb4");
        assert!(rx1.try_iter().all(|c| !String::from_utf8_lossy(&c).contains("bb4")), "the old channel gets nothing new");
        assert!(terms.attach("other card", channel_into().0).is_err());
    }

    #[test]
    fn reopen_for_a_live_card_returns_the_same_session() {
        let repo = TempRepo::new();
        let terms = Terminals::default();
        let open = |card| terms.open(card, &pick_shell(), repo.path(), 100, 30, channel_into().0).unwrap().id;
        let a = open("card");
        assert_eq!(open("card"), a);
        assert_ne!(open("card 2"), a);
        terms.close("card");
        assert_ne!(open("card"), a, "a closed shell is not reused");
    }

    #[test]
    fn closing_a_card_ends_its_spot_shells_too() {
        let repo = TempRepo::new();
        let terms = Terminals::default();
        let open = |card| terms.open(card, &pick_shell(), repo.path(), 100, 30, channel_into().0).unwrap().id;
        let (a, b, other) = (open("card@F:/wt-a"), open("card@F:/wt-b"), open("card2@F:/wt-a"));
        terms.close("card");
        assert!(terms.live("card@F:/wt-a").is_none() && terms.live("card@F:/wt-b").is_none(), "both spot shells end");
        assert_eq!(terms.live("card2@F:/wt-a"), Some(other), "another card's shell keeps running");
        assert_ne!(a, b);
    }

    #[test]
    fn a_shell_runs_in_the_worktree_and_reports_its_end() {
        let repo = TempRepo::new();
        std::fs::write(repo.path().join("marker-file.txt"), b"x").unwrap();
        let (tx, rx) = channel();
        let mut session = Session::open(&pick_shell(), repo.path(), 100, 30, move |c| {
            let _ = tx.send(c);
        })
        .unwrap();
        // `ls` in bash and `dir` in the Windows shells both list the folder
        let list = if pick_shell().program.ends_with("bash.exe") || cfg!(not(windows)) { "ls\r" } else { "dir\r" };
        session.write(list.as_bytes()).unwrap();
        let mut seen = Vec::new();
        let until = Instant::now() + Duration::from_secs(20);
        while !String::from_utf8_lossy(&seen).contains("marker-file.txt") {
            assert!(Instant::now() < until, "no listing: {}", String::from_utf8_lossy(&seen));
            if let Ok(Some(chunk)) = rx.recv_timeout(Duration::from_millis(200)) {
                // the Windows console asks where the cursor is and waits; a real terminal (xterm.js) answers
                if String::from_utf8_lossy(&chunk).contains("\x1b[6n") {
                    session.write(b"\x1b[1;1R").unwrap();
                }
                seen.extend(chunk);
            }
        }
        session.write(b"exit\r").unwrap();
        let until = Instant::now() + Duration::from_secs(20);
        loop {
            assert!(Instant::now() < until, "the shell did not end");
            if let Ok(None) = rx.recv_timeout(Duration::from_millis(200)) {
                break;
            }
        }
    }
}
