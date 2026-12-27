//! Saved boards (one JSON file the interface owns the shape of) and other small JSON files.

use crate::error::AppError;
use serde_json::Value;
use std::path::Path;

const FILE: &str = "boards.json";

/// Counts saves, so two saves never share a temp file.
static SAVES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Reads the saved boards. A damaged file is renamed aside and `null` is returned.
pub fn load_boards(dir: &Path) -> Result<Value, AppError> {
    load_json(dir, FILE)
}

/// The boards for a reader that must not touch the file: a missing or damaged one gives `None`.
pub fn peek_boards(dir: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(dir.join(FILE)).ok()?).ok()
}

/// Saves the boards, replacing the file only once the new one is fully written.
pub fn save_boards(dir: &Path, boards: &Value) -> Result<(), AppError> {
    save_json(dir, FILE, boards)
}

/// Reads JSON file `name` in `dir`. A missing file gives `null`; a damaged one is renamed aside and gives `null`.
pub fn load_json(dir: &Path, name: &str) -> Result<Value, AppError> {
    let file = dir.join(name);
    let bytes = match std::fs::read(&file) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Value::Null),
        Err(e) => return Err(e.into()),
    };
    match serde_json::from_slice(&bytes) {
        Ok(v) => Ok(v),
        Err(_) => {
            let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            std::fs::rename(&file, dir.join(format!("{name}.broken-{stamp}")))?;
            Ok(Value::Null)
        }
    }
}

/// Saves `value` as JSON file `name` in `dir`, replacing the file only once the new one is fully written.
pub fn save_json(dir: &Path, name: &str, value: &Value) -> Result<(), AppError> {
    std::fs::create_dir_all(dir)?;
    let n = SAVES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = dir.join(format!("{name}.{}-{n}.tmp", std::process::id()));
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| AppError::Refused(e.to_string()))?;
    {
        use std::io::Write;
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(&bytes)?;
        f.sync_all()?;
    }
    std::fs::rename(&tmp, dir.join(name))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn saves_and_loads() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(load_boards(dir.path()).unwrap(), Value::Null);
        let boards = json!({"current": "a", "boards": [{"name": "a", "cards": []}]});
        save_boards(dir.path(), &boards).unwrap();
        assert_eq!(load_boards(dir.path()).unwrap(), boards);
        assert!(!dir.path().join("boards.json.tmp").exists());
    }

    #[test]
    fn corrupt_file_is_kept_aside_and_nothing_returned() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("boards.json"), b"{broken").unwrap();
        assert_eq!(load_boards(dir.path()).unwrap(), Value::Null);
        let kept: Vec<_> = std::fs::read_dir(dir.path()).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        assert!(kept.iter().any(|n| n.starts_with("boards.json.broken")), "{kept:?}");
    }

    #[test]
    fn missing_folder_is_created_on_save() {
        let dir = tempfile::tempdir().unwrap();
        let nested = dir.path().join("a").join("b");
        save_boards(&nested, &json!([])).unwrap();
        assert_eq!(load_boards(&nested).unwrap(), json!([]));
    }

    #[test]
    fn save_boards_uses_unique_temp_files() {
        let dir = tempfile::tempdir().unwrap();
        // a leftover at the old fixed temp name must not block saving
        std::fs::create_dir(dir.path().join("boards.json.tmp")).unwrap();
        save_boards(dir.path(), &json!({"n": 1})).unwrap();
        save_boards(dir.path(), &json!({"n": 2})).unwrap();
        assert_eq!(load_boards(dir.path()).unwrap(), json!({"n": 2}));
        let left: Vec<_> = std::fs::read_dir(dir.path()).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.ends_with(".tmp") && n != "boards.json.tmp").collect();
        assert!(left.is_empty(), "{left:?}");
    }
}
