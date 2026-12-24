//! The global key that brings the window back from anywhere.

use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

/// Runs `registrar` for `accel` and turns any failure into a message the Settings dialog shows.
fn register_with<E>(accel: &str, registrar: impl FnOnce(&str) -> Result<(), E>) -> Result<(), String> {
    registrar(accel).map_err(|_| format!("{accel} is in use by another app. Pick another key."))
}

/// Refuses a key combination that cannot be read, before the current key is given up.
fn check(accel: &str) -> Result<(), String> {
    accel.parse::<Shortcut>().map(drop).map_err(|_| "That key combination cannot be used. Pick another key.".to_string())
}

/// Makes `accel` (like "Ctrl+Alt+Shift+E") show the window, replacing any earlier key.
/// Returns the message to show when the key cannot be taken; never panics.
pub fn register(app: &AppHandle, accel: &str) -> Result<(), String> {
    check(accel)?;
    let shortcuts = app.global_shortcut();
    let _ = shortcuts.unregister_all();
    register_with(accel, |a| {
        shortcuts.on_shortcut(a, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                crate::show_main(app);
            }
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unreadable_key_is_refused_with_its_own_message() {
        assert_eq!(check("Ctrl+Nope"), Err("That key combination cannot be used. Pick another key.".to_string()));
        assert_eq!(check("Ctrl+Alt+Shift+E"), Ok(()));
    }

    #[test]
    fn a_failed_registration_is_reported_not_fatal() {
        let got = register_with("Ctrl+Alt+Shift+E", |_| Err("taken"));
        assert_eq!(got, Err("Ctrl+Alt+Shift+E is in use by another app. Pick another key.".to_string()));
        assert_eq!(register_with("Ctrl+Alt+K", |_| Ok::<(), ()>(())), Ok(()));
    }
}
