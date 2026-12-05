// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/system.rs
// Responsibility:   Implements system.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Funkcje systemowe Windows: położenie kursora i kopiowanie zaznaczenia (Ctrl+C). Poza Windows — wartości zastępcze.

/// Położenie kursora w pikselach fizycznych ekranu.
pub fn cursor_position() -> (i32, i32) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut p = POINT { x: 0, y: 0 };
        // SAFETY: wskaźnik na lokalną strukturę.
        if unsafe { GetCursorPos(&mut p) } != 0 {
            return (p.x, p.y);
        }
    }
    (200, 200)
}

/// Wysyła Ctrl+C do okna na pierwszym planie (zaznaczenie trafia do schowka). Rezerwa dla UI Automation.
pub fn send_copy() {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
        fn key_input(vk: u16, key_up: bool) -> INPUT {
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if key_up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 },
                },
            }
        }
        let inputs = [key_input(VK_CONTROL, false), key_input(0x43, false), key_input(0x43, true), key_input(VK_CONTROL, true)];
        // SAFETY: tablica INPUT o poprawnym rozmiarze struktury.
        unsafe {
            SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32);
        }
    }
}

/// Przesuwa okno tak, by w całości mieściło się na monitorze `(x, y, szerokość, wysokość)`.
pub fn fit_to_monitor(pos: (i32, i32), window: (i32, i32), monitor: (i32, i32, i32, i32)) -> (i32, i32) {
    let (mx, my, mw, mh) = monitor;
    let x = pos.0.min(mx + mw - window.0).max(mx);
    let y = pos.1.min(my + mh - window.1).max(my);
    (x, y)
}

#[cfg(test)]
mod tests {
    use super::fit_to_monitor;

    #[test]
    fn window_at_edge_returns_to_monitor() {
        let m = (0, 0, 1920, 1080);
        assert_eq!(fit_to_monitor((100, 100), (340, 260), m), (100, 100));
        assert_eq!(fit_to_monitor((1900, 1000), (340, 260), m), (1580, 820));
        assert_eq!(fit_to_monitor((-50, -10), (340, 260), m), (0, 0));
    }

    #[test]
    fn second_monitor_with_negative_origin() {
        let m = (-1920, 0, 1920, 1080);
        assert_eq!(fit_to_monitor((-10, 500), (340, 260), m), (-340, 500));
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
