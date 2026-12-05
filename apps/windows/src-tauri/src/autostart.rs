// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/autostart.rs
// Responsibility:   Implements autostart.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Autostart po zalogowaniu: wartość „Danaco Too” w `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` z poleceniem
//! `"<ścieżka exe>" --hidden` (start w zasobniku). Tylko bieżący użytkownik — jak instalator NSIS (`currentUser`);
//! plugin autostartu Tauri w trybie domyślnym pisze do HKLM, gdy proces ma token administratora.

use auto_launch::{AutoLaunch, AutoLaunchBuilder, WindowsEnableMode};

pub const NAME: &str = "Danaco Too";
pub const HIDDEN_ARGUMENT: &str = "--hidden";

fn command() -> Result<AutoLaunch, String> {
    let exe = std::env::current_exe().map_err(|e| format!("ścieżka programu: {e}"))?;
    // Cudzysłów: katalog instalacji „Danaco Too” zawiera spację.
    let path = if cfg!(windows) { format!("\"{}\"", exe.display()) } else { exe.display().to_string() };
    AutoLaunchBuilder::new()
        .set_app_name(NAME)
        .set_app_path(&path)
        .set_args(&[HIDDEN_ARGUMENT])
        .set_windows_enable_mode(WindowsEnableMode::CurrentUser)
        .build()
        .map_err(|e| e.to_string())
}

pub fn enabled() -> bool {
    command().and_then(|a| a.is_enabled().map_err(|e| e.to_string())).unwrap_or(false)
}

pub fn set(enable: bool) -> Result<bool, String> {
    let a = command()?;
    if enable { a.enable() } else { a.disable() }.map_err(|e| e.to_string())?;
    Ok(a.is_enabled().unwrap_or(enable))
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
