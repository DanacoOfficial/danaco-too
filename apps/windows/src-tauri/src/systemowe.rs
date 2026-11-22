// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//! Funkcje systemowe Windows: położenie kursora i kopiowanie zaznaczenia (Ctrl+C). Poza Windows — wartości zastępcze.

/// Położenie kursora w pikselach fizycznych ekranu.
pub fn polozenie_kursora() -> (i32, i32) {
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
pub fn wyslij_kopiuj() {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
        fn klawisz(vk: u16, w_gore: bool) -> INPUT {
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if w_gore { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 },
                },
            }
        }
        let wejscia = [klawisz(VK_CONTROL, false), klawisz(0x43, false), klawisz(0x43, true), klawisz(VK_CONTROL, true)];
        // SAFETY: tablica INPUT o poprawnym rozmiarze struktury.
        unsafe {
            SendInput(wejscia.len() as u32, wejscia.as_ptr(), std::mem::size_of::<INPUT>() as i32);
        }
    }
}

/// Przesuwa okno tak, by w całości mieściło się na monitorze `(x, y, szerokość, wysokość)`.
pub fn dopasuj_do_monitora(poz: (i32, i32), okno: (i32, i32), monitor: (i32, i32, i32, i32)) -> (i32, i32) {
    let (mx, my, mw, mh) = monitor;
    let x = poz.0.min(mx + mw - okno.0).max(mx);
    let y = poz.1.min(my + mh - okno.1).max(my);
    (x, y)
}

#[cfg(test)]
mod testy {
    use super::dopasuj_do_monitora;

    #[test]
    fn okno_przy_krawedzi_wraca_na_monitor() {
        let m = (0, 0, 1920, 1080);
        assert_eq!(dopasuj_do_monitora((100, 100), (340, 260), m), (100, 100));
        assert_eq!(dopasuj_do_monitora((1900, 1000), (340, 260), m), (1580, 820));
        assert_eq!(dopasuj_do_monitora((-50, -10), (340, 260), m), (0, 0));
    }

    #[test]
    fn drugi_monitor_z_ujemnym_poczatkiem() {
        let m = (-1920, 0, 1920, 1080);
        assert_eq!(dopasuj_do_monitora((-10, 500), (340, 260), m), (-340, 500));
    }
}
