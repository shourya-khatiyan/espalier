//! Errors sent to the interface.

use serde::Serialize;

/// Everything that can go wrong in a command, tagged by `kind` for the interface.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", content = "detail")]
pub enum AppError {
    /// The folder is not inside a git repository.
    NotARepo,
    /// What the user saw no longer matches the disk; nothing was changed.
    Stale,
    /// A required program is not installed.
    Missing(String),
    /// The program did not finish in time.
    Timeout,
    /// The action is not allowed; the text says why.
    Refused(String),
    /// Git ran and failed.
    Git { args: String, stderr: String, code: i32 },
}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::Refused(e.to_string())
    }
}
