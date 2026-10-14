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
