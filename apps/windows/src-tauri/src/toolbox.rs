// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/toolbox.rs
// Responsibility:   Implements toolbox.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Przybornik krawędzi: wąski uchwyt przy wybranej krawędzi wybranego monitora, wysuwany po najechaniu kursorem albo
//! skrótem (Ctrl+Alt+P) do paska z szybkimi działaniami. Okno zawsze na wierzchu, bez paska zadań, z animacją wysuwania.
//! Opcja „Rezerwuj miejsce przy krawędzi” rejestruje wysunięty pasek jako AppBar (`SHAppBarMessage`): system zmniejsza
//! obszar roboczy, więc okna programów nie zasłaniają przybornika (wtedy pasek się nie chowa).
//! Geometria jest czystą funkcją (testy na Linuksie); AppBar tylko na Windows.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Edge {
    // Aliasy czytają wartości zapisane przez wersję 0.1.4 (lewa, prawa, gorna, dolna).
    #[serde(alias = "lewa")]
    Left,
    #[default]
    #[serde(alias = "prawa")]
    Right,
    #[serde(alias = "gorna")]
    Top,
    #[serde(alias = "dolna")]
    Bottom,
}

impl Edge {
    pub fn from_string(t: &str) -> Option<Self> {
        match t {
            "left" => Some(Self::Left),
            "right" => Some(Self::Right),
            "top" => Some(Self::Top),
            "bottom" => Some(Self::Bottom),
            _ => None,
        }
    }
    pub fn vertical(self) -> bool {
        matches!(self, Self::Left | Self::Right)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Hidden,
    Extended,
    Settings,
}

impl Mode {
    pub fn from_string(t: &str) -> Option<Self> {
        match t {
            "hidden" => Some(Self::Hidden),
            "extended" => Some(Self::Extended),
            "settings" => Some(Self::Settings),
            _ => None,
        }
    }
}

/// Struktura zawiera ustawienia przybornika zapisywane w `settings.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ToolboxSettings {
    // Aliasy czytają pola zapisane przez wersję 0.1.4 w pliku ustawienia.json.
    #[serde(alias = "wlaczony")]
    pub enabled: bool,
    #[serde(alias = "krawedz")]
    pub edge: Edge,
    /// To jest nazwa monitora systemu (na przykład `\\.\DISPLAY2`); brak = monitor główny.
    pub monitor: Option<String>,
    #[serde(alias = "rezerwuj")]
    pub reserve: bool,
}

/// To jest prostokąt w pikselach fizycznych ekranu wirtualnego.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// Funkcja zwraca rozmiar paska w trybie (piksele logiczne): (grubość w poprzek krawędzi, długość wzdłuż krawędzi).
pub fn dimensions(mode: Mode) -> (f64, f64) {
    match mode {
        Mode::Hidden => (6.0, 120.0),
        Mode::Extended => (68.0, 332.0),
        Mode::Settings => (300.0, 480.0),
    }
}

/// Funkcja zwraca położenie paska przy krawędzi obszaru roboczego monitora, wyśrodkowane wzdłuż krawędzi i przycięte do obszaru.
pub fn rect(edge: Edge, area: Rect, mode: Mode, scale: f64) -> Rect {
    let (gr, len) = dimensions(mode);
    let (gr, len) = ((gr * scale).round() as i32, (len * scale).round() as i32);
    if edge.vertical() {
        let (w, h) = (gr.min(area.w), len.min(area.h));
        let x = if edge == Edge::Left { area.x } else { area.x + area.w - w };
        Rect { x, y: area.y + (area.h - h) / 2, w, h }
    } else {
        let (w, h) = (len.min(area.w), gr.min(area.h));
        let y = if edge == Edge::Top { area.y } else { area.y + area.h - h };
        Rect { x: area.x + (area.w - w) / 2, y, w, h }
    }
}

/// Funkcja zwraca klatki animacji wysuwania (wygładzenie „ease-out”), ostatnia jest celem.
pub fn frames(start: Rect, target: Rect, n: usize) -> Vec<Rect> {
    let n = n.max(1);
    (1..=n)
        .map(|i| {
            let t = i as f64 / n as f64;
            let e = 1.0 - (1.0 - t).powi(3);
            let l = |a: i32, b: i32| a + ((b - a) as f64 * e).round() as i32;
            Rect { x: l(start.x, target.x), y: l(start.y, target.y), w: l(start.w, target.w), h: l(start.h, target.h) }
        })
        .collect()
}

/// Moduł obsługuje AppBar (Windows): rejestrację paska przy krawędzi i rezerwację miejsca w obszarze roboczym.
#[cfg(windows)]
pub mod appbar {
    use super::{Edge, Rect};
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::Shell::{
        SHAppBarMessage, ABE_BOTTOM, ABE_LEFT, ABE_RIGHT, ABE_TOP, ABM_NEW, ABM_QUERYPOS, ABM_REMOVE, ABM_SETPOS, APPBARDATA,
    };
    use windows::Win32::UI::WindowsAndMessaging::WM_USER;

    fn data(hwnd: isize) -> APPBARDATA {
        APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            hWnd: HWND(hwnd as *mut core::ffi::c_void),
            uCallbackMessage: WM_USER + 0x7A,
            ..Default::default()
        }
    }

    /// Rejestruje okno jako AppBar przy krawędzi monitora `monitor` (pełny prostokąt monitora) i zwraca prostokąt, który
    /// system przydzielił paskowi o grubości `thickness`.
    pub fn register(hwnd: isize, edge: Edge, monitor: Rect, thickness: i32) -> Result<Rect, String> {
        let mut d = data(hwnd);
        // SAFETY: APPBARDATA ma poprawny cbSize i uchwyt okna aplikacji.
        unsafe {
            SHAppBarMessage(ABM_REMOVE, &mut d);
            if SHAppBarMessage(ABM_NEW, &mut d) == 0 {
                return Err("SHAppBarMessage(ABM_NEW) odrzucone".into());
            }
        }
        d.uEdge = match edge {
            Edge::Left => ABE_LEFT,
            Edge::Right => ABE_RIGHT,
            Edge::Top => ABE_TOP,
            Edge::Bottom => ABE_BOTTOM,
        };
        let (l, t, r, b) = (monitor.x, monitor.y, monitor.x + monitor.w, monitor.y + monitor.h);
        d.rc = RECT { left: l, top: t, right: r, bottom: b };
        // SAFETY: jak wyżej; system poprawia rc w QUERYPOS.
        unsafe { SHAppBarMessage(ABM_QUERYPOS, &mut d) };
        match edge {
            Edge::Left => d.rc.right = d.rc.left + thickness,
            Edge::Right => d.rc.left = d.rc.right - thickness,
            Edge::Top => d.rc.bottom = d.rc.top + thickness,
            Edge::Bottom => d.rc.top = d.rc.bottom - thickness,
        }
        // SAFETY: warunki są takie same jak wyżej.
        unsafe { SHAppBarMessage(ABM_SETPOS, &mut d) };
        Ok(Rect { x: d.rc.left, y: d.rc.top, w: d.rc.right - d.rc.left, h: d.rc.bottom - d.rc.top })
    }

    pub fn remove(hwnd: isize) {
        let mut d = data(hwnd);
        // SAFETY: wyrejestrowanie (bezpieczne także dla okna, które nie było AppBarem).
        unsafe { SHAppBarMessage(ABM_REMOVE, &mut d) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FHD: Rect = Rect { x: 0, y: 0, w: 1920, h: 1040 };

    #[test]
    fn handle_at_right_edge_centered() {
        assert_eq!(rect(Edge::Right, FHD, Mode::Hidden, 1.0), Rect { x: 1914, y: 460, w: 6, h: 120 });
        assert_eq!(rect(Edge::Right, FHD, Mode::Extended, 1.0), Rect { x: 1852, y: 354, w: 68, h: 332 });
    }

    #[test]
    fn horizontal_edges_and_scale() {
        assert_eq!(rect(Edge::Top, FHD, Mode::Extended, 1.0), Rect { x: 794, y: 0, w: 332, h: 68 });
        assert_eq!(rect(Edge::Bottom, FHD, Mode::Hidden, 1.5), Rect { x: 870, y: 1031, w: 180, h: 9 });
        assert_eq!(rect(Edge::Left, FHD, Mode::Settings, 1.0).x, 0);
    }

    #[test]
    fn second_monitor_with_negative_origin_and_small_screen() {
        let left = Rect { x: -1280, y: 0, w: 1280, h: 984 };
        assert_eq!(rect(Edge::Left, left, Mode::Hidden, 1.0), Rect { x: -1280, y: 432, w: 6, h: 120 });
        let small = Rect { x: 0, y: 0, w: 800, h: 300 };
        let p = rect(Edge::Right, small, Mode::Settings, 1.0);
        assert!(p.h <= 300 && p.y >= 0 && p.x + p.w == 800);
    }

    #[test]
    fn animation_ends_at_target_and_starts_near_start() {
        let start = rect(Edge::Right, FHD, Mode::Hidden, 1.0);
        let target = rect(Edge::Right, FHD, Mode::Extended, 1.0);
        let k = frames(start, target, 8);
        assert_eq!(k.len(), 8);
        assert_eq!(*k.last().unwrap(), target);
        assert!(k[0].w > start.w && k[0].w < target.w);
        assert!(k.windows(2).all(|p| p[1].w >= p[0].w));
    }

    #[test]
    fn settings_from_strings_and_save() {
        assert_eq!(Edge::from_string("top"), Some(Edge::Top));
        assert_eq!(Edge::from_string("center"), None);
        assert_eq!(Mode::from_string("settings"), Some(Mode::Settings));
        let u: ToolboxSettings = serde_json::from_str(r#"{"enabled":true,"edge":"left"}"#).unwrap();
        assert_eq!(u, ToolboxSettings { enabled: true, edge: Edge::Left, monitor: None, reserve: false });
        assert_eq!(serde_json::from_str::<ToolboxSettings>("{}").unwrap(), ToolboxSettings::default());
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
