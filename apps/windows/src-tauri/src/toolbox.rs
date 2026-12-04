// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//! Przybornik krawędzi: wąski uchwyt przy wybranej krawędzi wybranego monitora, wysuwany po najechaniu kursorem albo
//! skrótem (Ctrl+Alt+P) do paska z szybkimi działaniami. Okno zawsze na wierzchu, bez paska zadań, z animacją wysuwania.
//! Opcja „Rezerwuj miejsce przy krawędzi” rejestruje wysunięty pasek jako AppBar (`SHAppBarMessage`): system zmniejsza
//! obszar roboczy, więc okna programów nie zasłaniają przybornika (wtedy pasek się nie chowa).
//! Geometria jest czystą funkcją (testy na Linuksie); AppBar tylko na Windows.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Krawedz {
    Lewa,
    #[default]
    Prawa,
    Gorna,
    Dolna,
}

impl Krawedz {
    pub fn z_napisu(t: &str) -> Option<Self> {
        match t {
            "lewa" => Some(Self::Lewa),
            "prawa" => Some(Self::Prawa),
            "gorna" => Some(Self::Gorna),
            "dolna" => Some(Self::Dolna),
            _ => None,
        }
    }
    pub fn pionowa(self) -> bool {
        matches!(self, Self::Lewa | Self::Prawa)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Tryb {
    Schowany,
    Wysuniety,
    Ustawienia,
}

impl Tryb {
    pub fn z_napisu(t: &str) -> Option<Self> {
        match t {
            "schowany" => Some(Self::Schowany),
            "wysuniety" => Some(Self::Wysuniety),
            "ustawienia" => Some(Self::Ustawienia),
            _ => None,
        }
    }
}

/// Ustawienia przybornika zapisywane w `ustawienia.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct UstawieniaPrzybornika {
    pub wlaczony: bool,
    pub krawedz: Krawedz,
    /// Nazwa monitora systemu (np. `\\.\DISPLAY2`); brak = monitor główny.
    pub monitor: Option<String>,
    pub rezerwuj: bool,
}

/// Prostokąt w pikselach fizycznych ekranu wirtualnego.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Prostokat {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// Rozmiar paska w trybie (piksele logiczne): (grubość w poprzek krawędzi, długość wzdłuż krawędzi).
pub fn wymiary(tryb: Tryb) -> (f64, f64) {
    match tryb {
        Tryb::Schowany => (6.0, 120.0),
        Tryb::Wysuniety => (68.0, 332.0),
        Tryb::Ustawienia => (300.0, 480.0),
    }
}

/// Położenie paska przy krawędzi obszaru roboczego monitora, wyśrodkowane wzdłuż krawędzi i przycięte do obszaru.
pub fn prostokat(krawedz: Krawedz, obszar: Prostokat, tryb: Tryb, skala: f64) -> Prostokat {
    let (gr, dl) = wymiary(tryb);
    let (gr, dl) = ((gr * skala).round() as i32, (dl * skala).round() as i32);
    if krawedz.pionowa() {
        let (w, h) = (gr.min(obszar.w), dl.min(obszar.h));
        let x = if krawedz == Krawedz::Lewa { obszar.x } else { obszar.x + obszar.w - w };
        Prostokat { x, y: obszar.y + (obszar.h - h) / 2, w, h }
    } else {
        let (w, h) = (dl.min(obszar.w), gr.min(obszar.h));
        let y = if krawedz == Krawedz::Gorna { obszar.y } else { obszar.y + obszar.h - h };
        Prostokat { x: obszar.x + (obszar.w - w) / 2, y, w, h }
    }
}

/// Klatki animacji wysuwania (wygładzenie „ease-out”), ostatnia = cel.
pub fn klatki(od: Prostokat, cel: Prostokat, n: usize) -> Vec<Prostokat> {
    let n = n.max(1);
    (1..=n)
        .map(|i| {
            let t = i as f64 / n as f64;
            let e = 1.0 - (1.0 - t).powi(3);
            let l = |a: i32, b: i32| a + ((b - a) as f64 * e).round() as i32;
            Prostokat { x: l(od.x, cel.x), y: l(od.y, cel.y), w: l(od.w, cel.w), h: l(od.h, cel.h) }
        })
        .collect()
}

/// AppBar (Windows): rejestracja paska przy krawędzi i rezerwacja miejsca w obszarze roboczym.
#[cfg(windows)]
pub mod appbar {
    use super::{Krawedz, Prostokat};
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::Shell::{
        SHAppBarMessage, ABE_BOTTOM, ABE_LEFT, ABE_RIGHT, ABE_TOP, ABM_NEW, ABM_QUERYPOS, ABM_REMOVE, ABM_SETPOS, APPBARDATA,
    };
    use windows::Win32::UI::WindowsAndMessaging::WM_USER;

    fn dane(hwnd: isize) -> APPBARDATA {
        APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            hWnd: HWND(hwnd as *mut core::ffi::c_void),
            uCallbackMessage: WM_USER + 0x7A,
            ..Default::default()
        }
    }

    /// Rejestruje okno jako AppBar przy krawędzi monitora `monitor` (pełny prostokąt monitora) i zwraca prostokąt, który
    /// system przydzielił paskowi o grubości `grubosc`.
    pub fn zarejestruj(hwnd: isize, krawedz: Krawedz, monitor: Prostokat, grubosc: i32) -> Result<Prostokat, String> {
        let mut d = dane(hwnd);
        // SAFETY: APPBARDATA z poprawnym cbSize i uchwytem okna aplikacji.
        unsafe {
            SHAppBarMessage(ABM_REMOVE, &mut d);
            if SHAppBarMessage(ABM_NEW, &mut d) == 0 {
                return Err("SHAppBarMessage(ABM_NEW) odrzucone".into());
            }
        }
        d.uEdge = match krawedz {
            Krawedz::Lewa => ABE_LEFT,
            Krawedz::Prawa => ABE_RIGHT,
            Krawedz::Gorna => ABE_TOP,
            Krawedz::Dolna => ABE_BOTTOM,
        };
        let (l, t, r, b) = (monitor.x, monitor.y, monitor.x + monitor.w, monitor.y + monitor.h);
        d.rc = RECT { left: l, top: t, right: r, bottom: b };
        // SAFETY: jak wyżej; system poprawia rc w QUERYPOS.
        unsafe { SHAppBarMessage(ABM_QUERYPOS, &mut d) };
        match krawedz {
            Krawedz::Lewa => d.rc.right = d.rc.left + grubosc,
            Krawedz::Prawa => d.rc.left = d.rc.right - grubosc,
            Krawedz::Gorna => d.rc.bottom = d.rc.top + grubosc,
            Krawedz::Dolna => d.rc.top = d.rc.bottom - grubosc,
        }
        // SAFETY: jak wyżej.
        unsafe { SHAppBarMessage(ABM_SETPOS, &mut d) };
        Ok(Prostokat { x: d.rc.left, y: d.rc.top, w: d.rc.right - d.rc.left, h: d.rc.bottom - d.rc.top })
    }

    pub fn usun(hwnd: isize) {
        let mut d = dane(hwnd);
        // SAFETY: wyrejestrowanie (bezpieczne także dla okna, które nie było AppBarem).
        unsafe { SHAppBarMessage(ABM_REMOVE, &mut d) };
    }
}

#[cfg(test)]
mod testy {
    use super::*;

    const FHD: Prostokat = Prostokat { x: 0, y: 0, w: 1920, h: 1040 };

    #[test]
    fn uchwyt_przy_prawej_krawedzi_wysrodkowany() {
        assert_eq!(prostokat(Krawedz::Prawa, FHD, Tryb::Schowany, 1.0), Prostokat { x: 1914, y: 460, w: 6, h: 120 });
        assert_eq!(prostokat(Krawedz::Prawa, FHD, Tryb::Wysuniety, 1.0), Prostokat { x: 1852, y: 354, w: 68, h: 332 });
    }

    #[test]
    fn krawedzie_poziome_i_skala() {
        assert_eq!(prostokat(Krawedz::Gorna, FHD, Tryb::Wysuniety, 1.0), Prostokat { x: 794, y: 0, w: 332, h: 68 });
        assert_eq!(prostokat(Krawedz::Dolna, FHD, Tryb::Schowany, 1.5), Prostokat { x: 870, y: 1031, w: 180, h: 9 });
        assert_eq!(prostokat(Krawedz::Lewa, FHD, Tryb::Ustawienia, 1.0).x, 0);
    }

    #[test]
    fn drugi_monitor_z_ujemnym_poczatkiem_i_maly_ekran() {
        let lewy = Prostokat { x: -1280, y: 0, w: 1280, h: 984 };
        assert_eq!(prostokat(Krawedz::Lewa, lewy, Tryb::Schowany, 1.0), Prostokat { x: -1280, y: 432, w: 6, h: 120 });
        let maly = Prostokat { x: 0, y: 0, w: 800, h: 300 };
        let p = prostokat(Krawedz::Prawa, maly, Tryb::Ustawienia, 1.0);
        assert!(p.h <= 300 && p.y >= 0 && p.x + p.w == 800);
    }

    #[test]
    fn animacja_konczy_sie_w_celu_i_zaczyna_blisko_startu() {
        let od = prostokat(Krawedz::Prawa, FHD, Tryb::Schowany, 1.0);
        let cel = prostokat(Krawedz::Prawa, FHD, Tryb::Wysuniety, 1.0);
        let k = klatki(od, cel, 8);
        assert_eq!(k.len(), 8);
        assert_eq!(*k.last().unwrap(), cel);
        assert!(k[0].w > od.w && k[0].w < cel.w);
        assert!(k.windows(2).all(|p| p[1].w >= p[0].w));
    }

    #[test]
    fn ustawienia_z_napisow_i_zapis() {
        assert_eq!(Krawedz::z_napisu("gorna"), Some(Krawedz::Gorna));
        assert_eq!(Krawedz::z_napisu("srodek"), None);
        assert_eq!(Tryb::z_napisu("ustawienia"), Some(Tryb::Ustawienia));
        let u: UstawieniaPrzybornika = serde_json::from_str(r#"{"wlaczony":true,"krawedz":"lewa"}"#).unwrap();
        assert_eq!(u, UstawieniaPrzybornika { wlaczony: true, krawedz: Krawedz::Lewa, monitor: None, rezerwuj: false });
        assert_eq!(serde_json::from_str::<UstawieniaPrzybornika>("{}").unwrap(), UstawieniaPrzybornika::default());
    }
}
