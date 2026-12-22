//! Settings the Rust side needs while the window is hidden, saved in `prefs.json`.

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

const FILE: &str = "prefs.json";

/// Saved settings. Unknown keys are ignored; a key with a bad value keeps its default.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Prefs {
    /// Minutes of quiet before a worktree "looks done"; 0 turns that off.
    pub idle_minutes: u8,
    /// Closing the window keeps Espalier running in the tray.
    pub close_to_tray: bool,
    /// Espalier starts hidden in the tray when the user logs in.
    pub start_at_login: bool,
    /// The global key that shows the window.
    pub hotkey: String,
    /// Alerts are paused until this time (milliseconds since 1970), if set.
    pub paused_until: Option<u64>,
    /// One-time tips the user has already seen, such as "tray".
    pub tips_seen: Vec<String>,
}

impl Default for Prefs {
    fn default() -> Self {
        Prefs { idle_minutes: 5, close_to_tray: true, start_at_login: false, hotkey: "Ctrl+Alt+Shift+E".into(), paused_until: None, tips_seen: Vec::new() }
    }
}

impl Prefs {
    /// Returns these prefs with each known key of `patch` applied, skipping keys whose value does not fit.
    pub fn merged(&self, patch: &Value) -> Prefs {
        let mut out = serde_json::to_value(self).expect("prefs serialize");
        for (key, value) in patch.as_object().into_iter().flatten() {
            let Some(old) = out.get(key).cloned() else { continue };
            out[key] = value.clone();
            if serde_json::from_value::<Prefs>(out.clone()).is_err() {
                out[key] = old;
            }
        }
        serde_json::from_value(out).unwrap_or_default()
    }

    /// True while alerts are paused at `now_ms` (milliseconds since 1970).
    pub fn paused(&self, now_ms: u64) -> bool {
        self.paused_until.is_some_and(|until| now_ms < until)
    }
}

/// Reads the prefs saved in `dir`; anything missing or damaged gives the defaults.
pub fn load(dir: &Path) -> Prefs {
    crate::store::load_json(dir, FILE).map(|v| Prefs::default().merged(&v)).unwrap_or_default()
}

/// Applies `patch` to `current`, saves the result in `dir` and returns it.
pub fn set(dir: &Path, current: &Prefs, patch: &Value) -> Result<Prefs, AppError> {
    let next = current.merged(patch);
    crate::store::save_json(dir, FILE, &serde_json::to_value(&next).expect("prefs serialize"))?;
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn missing_file_gives_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let p = load(dir.path());
        assert_eq!(p, Prefs::default());
        assert_eq!((p.idle_minutes, p.close_to_tray, p.start_at_login), (5, true, false));
        assert_eq!(p.hotkey, "Ctrl+Alt+Shift+E");
        assert_eq!((p.paused_until, p.tips_seen.len()), (None, 0));
    }

    #[test]
    fn unknown_keys_are_ignored_and_bad_values_default() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("prefs.json"), r#"{"idle_minutes": 9, "close_to_tray": "yes", "zzz": 1}"#).unwrap();
        let p = load(dir.path());
        assert_eq!(p.idle_minutes, 9);
        assert!(p.close_to_tray);
    }

    #[test]
    fn set_merges_and_saves() {
        let dir = tempfile::tempdir().unwrap();
        let p = set(dir.path(), &Prefs::default(), &json!({"hotkey": "Ctrl+Alt+K", "tips_seen": ["tray"], "idle_minutes": -1})).unwrap();
        assert_eq!(p.hotkey, "Ctrl+Alt+K");
        assert_eq!(p.tips_seen, vec!["tray".to_string()]);
        assert_eq!(p.idle_minutes, 5);
        assert_eq!(load(dir.path()), p);
    }
}
