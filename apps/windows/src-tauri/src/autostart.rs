// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//! Autostart po zalogowaniu: wartość „Danaco Too” w `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` z poleceniem
//! `"<ścieżka exe>" --ukryty` (start w zasobniku). Tylko bieżący użytkownik — jak instalator NSIS (`currentUser`);
//! plugin autostartu Tauri w trybie domyślnym pisze do HKLM, gdy proces ma token administratora.

use auto_launch::{AutoLaunch, AutoLaunchBuilder, WindowsEnableMode};

pub const NAZWA: &str = "Danaco Too";
pub const ARGUMENT_UKRYTY: &str = "--ukryty";

fn polecenie() -> Result<AutoLaunch, String> {
    let exe = std::env::current_exe().map_err(|e| format!("ścieżka programu: {e}"))?;
    // Cudzysłów: katalog instalacji „Danaco Too” zawiera spację.
    let sciezka = if cfg!(windows) { format!("\"{}\"", exe.display()) } else { exe.display().to_string() };
    AutoLaunchBuilder::new()
        .set_app_name(NAZWA)
        .set_app_path(&sciezka)
        .set_args(&[ARGUMENT_UKRYTY])
        .set_windows_enable_mode(WindowsEnableMode::CurrentUser)
        .build()
        .map_err(|e| e.to_string())
}

pub fn wlaczony() -> bool {
    polecenie().and_then(|a| a.is_enabled().map_err(|e| e.to_string())).unwrap_or(false)
}

pub fn ustaw(wlacz: bool) -> Result<bool, String> {
    let a = polecenie()?;
    if wlacz { a.enable() } else { a.disable() }.map_err(|e| e.to_string())?;
    Ok(a.is_enabled().unwrap_or(wlacz))
}
