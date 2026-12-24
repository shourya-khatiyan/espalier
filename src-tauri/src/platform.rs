//! Operating-system specific helpers, one small function per concern.
//! Other systems get a no-op so callers never need their own `cfg`.

/// Whether a left click on the tray icon opens its menu (the macOS habit).
pub fn tray_menu_on_left_click() -> bool {
    cfg!(target_os = "macos")
}

/// Whether a left click on the tray icon brings the window back (the Windows habit).
pub fn tray_click_opens_window() -> bool {
    cfg!(windows)
}

/// Shows `count` (the "need you" number) on the taskbar or dock button, or nothing at 0.
/// Windows draws it as an overlay icon; macOS and Linux use the system badge.
pub fn set_badge(window: &tauri::WebviewWindow, count: usize) {
    #[cfg(windows)]
    let _ = window.set_overlay_icon((count > 0).then(|| tauri::image::Image::new_owned(badge_pixels(count), BADGE, BADGE)));
    #[cfg(not(windows))]
    let _ = window.set_badge_count((count > 0).then_some(count as i64));
}

/// Side of the drawn badge in pixels.
#[cfg(any(windows, test))]
const BADGE: u32 = 32;

/// A 3×5 pixel font for the digits and "+", one row per byte, high bit on the left.
#[cfg(any(windows, test))]
fn glyph(c: char) -> [u8; 5] {
    match c {
        '0' => [7, 5, 5, 5, 7],
        '1' => [2, 6, 2, 2, 7],
        '2' => [7, 1, 7, 4, 7],
        '3' => [7, 1, 7, 1, 7],
        '4' => [5, 5, 7, 1, 1],
        '5' => [7, 4, 7, 1, 7],
        '6' => [7, 4, 7, 5, 7],
        '7' => [7, 1, 1, 1, 1],
        '8' => [7, 5, 7, 5, 7],
        '9' => [7, 5, 7, 1, 7],
        _ => [0, 2, 7, 2, 0],
    }
}

/// RGBA pixels of an orange circle with the count in white; above 9 it reads "9+".
#[cfg(any(windows, test))]
fn badge_pixels(count: usize) -> Vec<u8> {
    let text = if count > 9 { "9+".to_string() } else { count.to_string() };
    let scale = if text.len() == 1 { 4 } else { 3 };
    let (w, h) = ((text.len() as u32 * 4 - 1) * scale, 5 * scale);
    let (left, top) = ((BADGE - w) / 2, (BADGE - h) / 2);
    let lit = |x: u32, y: u32| {
        if x < left || y < top || x >= left + w || y >= top + h {
            return false;
        }
        let (gx, gy) = ((x - left) / scale, (y - top) / scale);
        let (ch, col) = ((gx / 4) as usize, gx % 4);
        col < 3 && glyph(text.chars().nth(ch).unwrap_or(' '))[gy as usize] & (4 >> col) != 0
    };
    let mut px = Vec::with_capacity((BADGE * BADGE * 4) as usize);
    for y in 0..BADGE {
        for x in 0..BADGE {
            let (dx, dy) = (x as i32 * 2 - BADGE as i32 + 1, y as i32 * 2 - BADGE as i32 + 1);
            let inside = dx * dx + dy * dy <= (BADGE as i32 - 1).pow(2);
            px.extend_from_slice(&match (inside, lit(x, y)) {
                (true, true) => [255, 255, 255, 255],
                (true, false) => [207, 87, 0, 255],
                _ => [0, 0, 0, 0],
            });
        }
    }
    px
}

#[cfg(test)]
mod tests {
    #[test]
    fn badge_draws_the_count_on_a_circle() {
        let px = super::badge_pixels(1);
        let at = |x: u32, y: u32| &px[((y * super::BADGE + x) * 4) as usize..][..4];
        assert_eq!(px.len(), (super::BADGE * super::BADGE * 4) as usize);
        assert_eq!(at(0, 0)[3], 0, "corners are clear");
        assert_eq!(at(16, 16), [255, 255, 255, 255], "the middle of a 1 is lit");
        assert_eq!(at(4, 16), [207, 87, 0, 255], "the edge is orange");
        assert_ne!(super::badge_pixels(12), super::badge_pixels(9), "above 9 reads 9+");
    }
}
