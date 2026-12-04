// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//! Tożsamość urządzenia: klucz Ed25519 (kontrakt wymaga Ed25519; TPM/NCrypt nie wspiera tej krzywej) oraz deviceId,
//! nazwa i poziom nadane przy parowaniu. Całość jest jednym poświadczeniem w Menedżerze poświadczeń Windows
//! (`CredWriteW`, typ ogólny, trwałość „komputer lokalny” — dostępne tylko dla zalogowanego konta, szyfrowane przez system).
//! Poza Windows magazyn jest atrapą w pamięci (testy i budowa na Linuksie). Zgoda użytkownika przed utworzeniem i usunięciem
//! klucza to interfejs `Zgoda`: Windows Hello (`ZgodaWindows`), a bez Hello — jawne okno potwierdzenia.

use crate::signature;
use ed25519_dalek::{Signer, SigningKey};
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

/// Nazwa poświadczenia w Menedżerze poświadczeń (Panel sterowania → Menedżer poświadczeń → Poświadczenia systemu Windows).
pub const NAZWA_POSWIADCZENIA: &str = "Danaco Too/urzadzenie";

/// Magazyn jednego sekretu tekstowego.
pub trait Magazyn: Send + Sync {
    fn nazwa(&self) -> &'static str;
    fn wczytaj(&self) -> Result<Option<String>, String>;
    fn zapisz(&self, wartosc: &str) -> Result<(), String>;
    fn usun(&self) -> Result<(), String>;
}

/// Atrapa w pamięci procesu: NIE jest ochroną. Tylko testy i hosty inne niż Windows.
#[derive(Default)]
pub struct MagazynPamieciowy(Mutex<Option<String>>);

impl Magazyn for MagazynPamieciowy {
    fn nazwa(&self) -> &'static str {
        "atrapa"
    }
    fn wczytaj(&self) -> Result<Option<String>, String> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn zapisz(&self, wartosc: &str) -> Result<(), String> {
        *self.0.lock().unwrap() = Some(wartosc.to_string());
        Ok(())
    }
    fn usun(&self) -> Result<(), String> {
        *self.0.lock().unwrap() = None;
        Ok(())
    }
}

#[cfg(windows)]
pub struct MenedzerPoswiadczen {
    cel: Vec<u16>,
}

#[cfg(windows)]
impl MenedzerPoswiadczen {
    pub fn nowy(nazwa: &str) -> Self {
        Self { cel: nazwa.encode_utf16().chain(std::iter::once(0)).collect() }
    }
}

#[cfg(windows)]
impl Magazyn for MenedzerPoswiadczen {
    fn nazwa(&self) -> &'static str {
        "menedzer-poswiadczen"
    }

    fn wczytaj(&self) -> Result<Option<String>, String> {
        use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND};
        use windows_sys::Win32::Security::Credentials::{CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC};
        let mut wsk: *mut CREDENTIALW = std::ptr::null_mut();
        // SAFETY: nazwa zakończona zerem; bufor zwalnia CredFree po skopiowaniu.
        let ok = unsafe { CredReadW(self.cel.as_ptr(), CRED_TYPE_GENERIC, 0, &mut wsk) };
        if ok == 0 {
            let kod = unsafe { GetLastError() };
            return if kod == ERROR_NOT_FOUND { Ok(None) } else { Err(format!("Menedżer poświadczeń: odczyt nieudany (kod {kod})")) };
        }
        let wynik = unsafe {
            let c = &*wsk;
            // Puste albo bez wskaźnika poświadczenie: `from_raw_parts` z null/len=0 jest UB, więc traktujemy je jak brak.
            let bajty = if c.CredentialBlob.is_null() || c.CredentialBlobSize == 0 {
                Vec::new()
            } else {
                std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize).to_vec()
            };
            CredFree(wsk as _);
            bajty
        };
        if wynik.is_empty() {
            // Poświadczenie istnieje, ale jest puste — tak samo bezużyteczne jak jego brak (parowanie od nowa).
            return Ok(None);
        }
        String::from_utf8(wynik).map(Some).map_err(|_| "Menedżer poświadczeń: uszkodzone poświadczenie".to_string())
    }

    fn zapisz(&self, wartosc: &str) -> Result<(), String> {
        use windows_sys::Win32::Security::Credentials::{CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};
        let mut blob = wartosc.as_bytes().to_vec();
        if blob.len() > 2560 {
            return Err("Menedżer poświadczeń: wartość za długa".into());
        }
        let uzytkownik: Vec<u16> = "Danaco Too".encode_utf16().chain(std::iter::once(0)).collect();
        let komentarz: Vec<u16> = "Klucz urządzenia Danaco Too (Ed25519) i identyfikator z parowania"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        // SAFETY: wszystkie wskaźniki wskazują na bufory żyjące do końca wywołania.
        let mut c: CREDENTIALW = unsafe { std::mem::zeroed() };
        c.Type = CRED_TYPE_GENERIC;
        c.TargetName = self.cel.as_ptr() as *mut u16;
        c.Comment = komentarz.as_ptr() as *mut u16;
        c.CredentialBlobSize = blob.len() as u32;
        c.CredentialBlob = blob.as_mut_ptr();
        c.Persist = CRED_PERSIST_LOCAL_MACHINE;
        c.UserName = uzytkownik.as_ptr() as *mut u16;
        let ok = unsafe { CredWriteW(&c, 0) };
        blob.iter_mut().for_each(|b| *b = 0);
        if ok == 0 {
            let kod = unsafe { windows_sys::Win32::Foundation::GetLastError() };
            return Err(format!("Menedżer poświadczeń: zapis nieudany (kod {kod})"));
        }
        Ok(())
    }

    fn usun(&self) -> Result<(), String> {
        use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND};
        use windows_sys::Win32::Security::Credentials::{CredDeleteW, CRED_TYPE_GENERIC};
        // SAFETY: nazwa zakończona zerem.
        let ok = unsafe { CredDeleteW(self.cel.as_ptr(), CRED_TYPE_GENERIC, 0) };
        if ok == 0 {
            let kod = unsafe { GetLastError() };
            if kod != ERROR_NOT_FOUND {
                return Err(format!("Menedżer poświadczeń: usunięcie nieudane (kod {kod})"));
            }
        }
        Ok(())
    }
}

pub fn domyslny_magazyn() -> Box<dyn Magazyn> {
    #[cfg(windows)]
    {
        Box::new(MenedzerPoswiadczen::nowy(NAZWA_POSWIADCZENIA))
    }
    #[cfg(not(windows))]
    {
        Box::new(MagazynPamieciowy::default())
    }
}

/// Zgoda użytkownika przed operacją na kluczu: Windows Hello (`UserConsentVerifier`), a gdy Hello nie jest skonfigurowane —
/// jawne okno potwierdzenia systemu z komunikatem, że Hello jest niedostępne. Poza Windows — atrapa (testy na Linuksie).
pub trait Zgoda: Send + Sync {
    /// Sposób potwierdzenia: `windows-hello`, `okno-potwierdzenia` albo `atrapa`.
    fn nazwa(&self) -> &'static str;
    /// Blokuje do decyzji użytkownika — wołać poza wątkiem interfejsu.
    fn potwierdz(&self, powod: &str) -> bool;
    /// Okno-rodzic dialogu (uchwyt HWND okna głównego).
    fn ustaw_okno(&self, _hwnd: isize) {}
    /// Sprawdza dostępność Hello (wołać w tle przy starcie).
    fn sprawdz(&self) {}
}

pub struct ZgodaAtrapa;

impl Zgoda for ZgodaAtrapa {
    fn nazwa(&self) -> &'static str {
        "atrapa"
    }
    fn potwierdz(&self, _powod: &str) -> bool {
        true
    }
}

/// Windows Hello przez WinRT (`Windows.Security.Credentials.UI.UserConsentVerifier`), dialog przypięty do okna aplikacji
/// (`IUserConsentVerifierInterop::RequestVerificationForWindowAsync`). Fallback: `MessageBoxW` Tak/Nie z jawnym komunikatem.
#[cfg(windows)]
pub struct ZgodaWindows {
    okno: std::sync::atomic::AtomicIsize,
    /// 0 = nie sprawdzono, 1 = Hello dostępne, 2 = trwale niedostępne (tylko wynik `CheckAvailabilityAsync`).
    dostepnosc: std::sync::atomic::AtomicU8,
    /// Serializuje wywołania zgody: WinRT i `MessageBoxW` nie mogą biec równolegle z dwóch wątków (np. dwa polecenia naraz).
    brama: Mutex<()>,
}

#[cfg(windows)]
impl Default for ZgodaWindows {
    fn default() -> Self {
        Self {
            okno: std::sync::atomic::AtomicIsize::new(0),
            dostepnosc: std::sync::atomic::AtomicU8::new(0),
            brama: Mutex::new(()),
        }
    }
}

#[cfg(windows)]
impl ZgodaWindows {
    fn hello_dostepne(&self) -> bool {
        use std::sync::atomic::Ordering;
        use windows::Security::Credentials::UI::{UserConsentVerifier, UserConsentVerifierAvailability};
        match self.dostepnosc.load(Ordering::Relaxed) {
            1 => return true,
            2 => return false,
            _ => {}
        }
        let jest = UserConsentVerifier::CheckAvailabilityAsync()
            .and_then(|o| o.join())
            .map(|a| a == UserConsentVerifierAvailability::Available)
            .unwrap_or(false);
        self.dostepnosc.store(if jest { 1 } else { 2 }, Ordering::Relaxed);
        jest
    }

    fn hello(&self, powod: &str) -> Result<bool, String> {
        use windows::core::{factory, HSTRING};
        use windows_future::IAsyncOperation;
        use windows::Security::Credentials::UI::{UserConsentVerificationResult, UserConsentVerifier};
        use windows::Win32::Foundation::HWND;
        use windows::Win32::System::WinRT::IUserConsentVerifierInterop;
        let komunikat = HSTRING::from(powod);
        let hwnd = self.okno.load(std::sync::atomic::Ordering::Relaxed);
        let operacja: IAsyncOperation<UserConsentVerificationResult> = if hwnd != 0 {
            let interop = factory::<UserConsentVerifier, IUserConsentVerifierInterop>().map_err(|e| e.to_string())?;
            // SAFETY: uchwyt okna głównego aplikacji, ważny przez cały czas życia procesu.
            unsafe { interop.RequestVerificationForWindowAsync(HWND(hwnd as *mut core::ffi::c_void), &komunikat) }.map_err(|e| e.to_string())?
        } else {
            UserConsentVerifier::RequestVerificationAsync(&komunikat).map_err(|e| e.to_string())?
        };
        Ok(operacja.join().map_err(|e| e.to_string())? == UserConsentVerificationResult::Verified)
    }

    fn okno_potwierdzenia(&self, powod: &str) -> bool {
        use windows::core::HSTRING;
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_ICONQUESTION, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO};
        let tresc = HSTRING::from(crate::texts::szablon(&["funkcjeUrzadzen", "hello", "niedostepne"], &[("powod", powod)]));
        let tytul = HSTRING::from(crate::texts::tekst(&["funkcjeUrzadzen", "hello", "niedostepneTytul"]));
        let hwnd = self.okno.load(std::sync::atomic::Ordering::Relaxed);
        let rodzic = (hwnd != 0).then(|| HWND(hwnd as *mut core::ffi::c_void));
        // SAFETY: napisy HSTRING żyją do końca wywołania; rodzic opcjonalny.
        unsafe { MessageBoxW(rodzic, &tresc, &tytul, MB_YESNO | MB_ICONQUESTION | MB_TOPMOST | MB_SETFOREGROUND) == IDYES }
    }
}

#[cfg(windows)]
impl Zgoda for ZgodaWindows {
    fn nazwa(&self) -> &'static str {
        match self.dostepnosc.load(std::sync::atomic::Ordering::Relaxed) {
            2 => "okno-potwierdzenia",
            _ => "windows-hello",
        }
    }
    fn potwierdz(&self, powod: &str) -> bool {
        // Jedna operacja zgody naraz (WinRT UserConsentVerifier i MessageBoxW nie są reentrantne).
        let _bramka = self.brama.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if self.hello_dostepne() {
            match self.hello(powod) {
                Ok(wynik) => return wynik,
                Err(_) => {
                    // Hello zgłosiło dostępność, ale to konkretne wywołanie się nie powiodło (np. czujnik chwilowo zajęty).
                    // NIE zapamiętujemy niedostępności na stałe — to degradowałoby wszystkie kolejne potwierdzenia do okna
                    // Tak/Nie (poziom device_password zamiast biometric). Awaryjne okno dotyczy tylko tego jednego wywołania.
                }
            }
        }
        self.okno_potwierdzenia(powod)
    }
    fn ustaw_okno(&self, hwnd: isize) {
        self.okno.store(hwnd, std::sync::atomic::Ordering::Relaxed);
    }
    fn sprawdz(&self) {
        let _ = self.hello_dostepne();
    }
}

/// Zgoda właściwa dla systemu: Windows Hello na Windows, atrapa gdzie indziej.
pub fn domyslna_zgoda() -> Box<dyn Zgoda> {
    #[cfg(windows)]
    {
        Box::new(ZgodaWindows::default())
    }
    #[cfg(not(windows))]
    {
        Box::new(ZgodaAtrapa)
    }
}

/// Zapis w poświadczeniu (JSON). `klucz` to 32 bajty ziarna Ed25519 w Base64.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Zapis {
    klucz: String,
    #[serde(default)]
    device_id: Option<String>,
    #[serde(default)]
    nazwa: Option<String>,
    #[serde(default)]
    poziom: Option<String>,
    #[serde(default)]
    utworzono: String,
}

/// Tożsamość bez klucza prywatnego — to, co widzi interfejs.
#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TozsamoscPubliczna {
    pub klucz_publiczny: String,
    pub device_id: Option<String>,
    pub nazwa: Option<String>,
    pub poziom: Option<String>,
    pub utworzono: String,
}

pub struct SkladKlucza {
    magazyn: Box<dyn Magazyn>,
    pamiec: Mutex<Option<Zapis>>,
}

fn klucz_z(zapis: &Zapis) -> Result<SigningKey, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let surowy = STANDARD.decode(&zapis.klucz).map_err(|_| "uszkodzony klucz urządzenia".to_string())?;
    let tablica: [u8; 32] = surowy.as_slice().try_into().map_err(|_| "uszkodzony klucz urządzenia".to_string())?;
    Ok(SigningKey::from_bytes(&tablica))
}

fn teraz_iso() -> String {
    // Bez zależności od chrono: sekundy uniksowe w zapisie ISO wystarczą do informacji „utworzono”.
    let s = signature::czas_unix();
    let (dni, reszta) = (s / 86_400, s % 86_400);
    let (h, m, sek) = (reszta / 3600, (reszta % 3600) / 60, reszta % 60);
    // Algorytm dni → data (Howard Hinnant, civil_from_days).
    let z = dni as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mies = if mp < 10 { mp + 3 } else { mp - 9 };
    let rok = yoe + era * 400 + if mies <= 2 { 1 } else { 0 };
    format!("{rok:04}-{mies:02}-{d:02}T{h:02}:{m:02}:{sek:02}Z")
}

impl SkladKlucza {
    pub fn nowy(magazyn: Box<dyn Magazyn>) -> Self {
        Self { magazyn, pamiec: Mutex::new(None) }
    }

    pub fn ochrona(&self) -> &'static str {
        self.magazyn.nazwa()
    }

    fn zapis(&self) -> Result<Option<Zapis>, String> {
        let mut pamiec = self.pamiec.lock().unwrap();
        if pamiec.is_none() {
            if let Some(tekst) = self.magazyn.wczytaj()? {
                *pamiec = Some(serde_json::from_str(&tekst).map_err(|_| "uszkodzone poświadczenie urządzenia".to_string())?);
            }
        }
        Ok(pamiec.clone())
    }

    fn utrwal(&self, zapis: Zapis) -> Result<(), String> {
        let tekst = serde_json::to_string(&zapis).map_err(|e| e.to_string())?;
        self.magazyn.zapisz(&tekst)?;
        *self.pamiec.lock().unwrap() = Some(zapis);
        Ok(())
    }

    pub fn istnieje(&self) -> bool {
        matches!(self.zapis(), Ok(Some(_)))
    }

    pub fn device_id(&self) -> Option<String> {
        self.zapis().ok().flatten().and_then(|z| z.device_id)
    }

    pub fn tozsamosc(&self) -> Result<Option<TozsamoscPubliczna>, String> {
        let Some(z) = self.zapis()? else { return Ok(None) };
        let k = klucz_z(&z)?;
        Ok(Some(TozsamoscPubliczna {
            klucz_publiczny: signature::base64(k.verifying_key().as_bytes()),
            device_id: z.device_id,
            nazwa: z.nazwa,
            poziom: z.poziom,
            utworzono: z.utworzono,
        }))
    }

    /// Wczytuje klucz albo tworzy nowy (pierwsze parowanie) i zapisuje go w magazynie. Cały cykl „sprawdź → wygeneruj →
    /// zapisz” biegnie pod jednym zamkiem `pamiec`, więc dwa równoległe wywołania nie wygenerują dwóch różnych kluczy
    /// (drugie zobaczyłoby klucz zapisany przez pierwsze dopiero po zwolnieniu zamka).
    pub fn pobierz_lub_utworz(&self) -> Result<SigningKey, String> {
        let mut pamiec = self.pamiec.lock().unwrap();
        if pamiec.is_none() {
            if let Some(tekst) = self.magazyn.wczytaj()? {
                *pamiec = Some(serde_json::from_str(&tekst).map_err(|_| "uszkodzone poświadczenie urządzenia".to_string())?);
            }
        }
        if let Some(z) = pamiec.as_ref() {
            return klucz_z(z);
        }
        let klucz = SigningKey::generate(&mut OsRng);
        let zapis = Zapis {
            klucz: signature::base64(&klucz.to_bytes()),
            device_id: None,
            nazwa: None,
            poziom: None,
            utworzono: teraz_iso(),
        };
        let tekst = serde_json::to_string(&zapis).map_err(|e| e.to_string())?;
        self.magazyn.zapisz(&tekst)?;
        *pamiec = Some(zapis);
        Ok(klucz)
    }

    pub fn publiczny_b64(&self) -> Result<String, String> {
        Ok(signature::base64(self.pobierz_lub_utworz()?.verifying_key().as_bytes()))
    }

    /// Zapamiętuje wynik parowania (deviceId, nazwa, poziom) obok klucza.
    pub fn ustaw_urzadzenie(&self, device_id: Option<String>, nazwa: Option<String>, poziom: Option<String>) -> Result<(), String> {
        let mut z = self.zapis()?.ok_or("Brak klucza urządzenia")?;
        z.device_id = device_id;
        z.nazwa = nazwa;
        z.poziom = poziom;
        self.utrwal(z)
    }

    pub fn podpisz(&self, tekst: &[u8]) -> Result<String, String> {
        let z = self.zapis()?.ok_or("Brak klucza urządzenia")?;
        Ok(signature::base64(&klucz_z(&z)?.sign(tekst).to_bytes()))
    }

    /// Usunięcie klucza (odwołanie parowania) — wywołujący odpowiada za zgodę użytkownika.
    pub fn usun(&self) -> Result<(), String> {
        self.magazyn.usun()?;
        *self.pamiec.lock().unwrap() = None;
        Ok(())
    }
}

#[cfg(test)]
mod testy {
    use super::*;
    use ed25519_dalek::{Signature, Verifier};

    #[test]
    fn klucz_jest_trwaly_i_podpis_sie_weryfikuje() {
        let sklad = SkladKlucza::nowy(Box::new(MagazynPamieciowy::default()));
        assert!(!sklad.istnieje());
        assert_eq!(sklad.tozsamosc().unwrap(), None);
        let pub1 = sklad.publiczny_b64().unwrap();
        assert!(sklad.istnieje());
        assert_eq!(pub1, sklad.publiczny_b64().unwrap(), "ten sam klucz po ponownym wczytaniu");
        let podpis_b64 = sklad.podpisz(b"tekst").unwrap();
        use base64::{engine::general_purpose::STANDARD, Engine};
        let pk = ed25519_dalek::VerifyingKey::from_bytes(&STANDARD.decode(&pub1).unwrap().try_into().unwrap()).unwrap();
        let sig = Signature::from_slice(&STANDARD.decode(podpis_b64).unwrap()).unwrap();
        assert!(pk.verify(b"tekst", &sig).is_ok());
        assert!(pk.verify(b"inny", &sig).is_err());
    }

    #[test]
    fn urzadzenie_zapisuje_sie_w_magazynie_i_wraca_po_ponownym_wczytaniu() {
        let magazyn = std::sync::Arc::new(MagazynPamieciowy::default());
        struct Wspolny(std::sync::Arc<MagazynPamieciowy>);
        impl Magazyn for Wspolny {
            fn nazwa(&self) -> &'static str {
                "test"
            }
            fn wczytaj(&self) -> Result<Option<String>, String> {
                self.0.wczytaj()
            }
            fn zapisz(&self, w: &str) -> Result<(), String> {
                self.0.zapisz(w)
            }
            fn usun(&self) -> Result<(), String> {
                self.0.usun()
            }
        }
        let a = SkladKlucza::nowy(Box::new(Wspolny(magazyn.clone())));
        let publiczny = a.publiczny_b64().unwrap();
        a.ustaw_urzadzenie(Some("dev-1".into()), Some("PC".into()), Some("full".into())).unwrap();
        let b = SkladKlucza::nowy(Box::new(Wspolny(magazyn.clone())));
        let t = b.tozsamosc().unwrap().unwrap();
        assert_eq!(t.klucz_publiczny, publiczny);
        assert_eq!(t.device_id.as_deref(), Some("dev-1"));
        assert_eq!(t.poziom.as_deref(), Some("full"));
        assert!(t.utworzono.ends_with('Z') && t.utworzono.len() == 20);
        assert!(!magazyn.wczytaj().unwrap().unwrap().contains(&publiczny), "w magazynie jest ziarno, nie klucz publiczny");
        b.usun().unwrap();
        assert!(!b.istnieje());
        assert_eq!(magazyn.wczytaj().unwrap(), None);
    }

    #[test]
    fn pobierz_lub_utworz_jest_atomowe_przy_rownoleglych_wywolaniach() {
        // Dwa wątki na tym samym składzie wołają pobierz_lub_utworz naraz — mają dostać ten sam klucz (jedno utworzenie),
        // nie dwa różne. Powtarzamy, bo wyścig jest probabilistyczny.
        use std::sync::Arc;
        for _ in 0..50 {
            let sklad = Arc::new(SkladKlucza::nowy(Box::new(MagazynPamieciowy::default())));
            let a = Arc::clone(&sklad);
            let b = Arc::clone(&sklad);
            let ha = std::thread::spawn(move || a.publiczny_b64().unwrap());
            let hb = std::thread::spawn(move || b.publiczny_b64().unwrap());
            assert_eq!(ha.join().unwrap(), hb.join().unwrap(), "oba wątki muszą widzieć ten sam klucz");
        }
    }

    #[test]
    fn rfc8032_wektor_testowy_1() {
        // RFC 8032 §7.1, TEST 1: pusta wiadomość.
        let sk: [u8; 32] = [
            0x9d, 0x61, 0xb1, 0x9d, 0xef, 0xfd, 0x5a, 0x60, 0xba, 0x84, 0x4a, 0xf4, 0x92, 0xec, 0x2c, 0xc4, 0x44, 0x49, 0xc5,
            0x69, 0x7b, 0x32, 0x69, 0x19, 0x70, 0x3b, 0xac, 0x03, 0x1c, 0xae, 0x7f, 0x60,
        ];
        let podpis = SigningKey::from_bytes(&sk).sign(b"").to_bytes();
        assert_eq!(&podpis[..8], &[0xe5, 0x56, 0x43, 0x00, 0xc3, 0x60, 0xac, 0x72]);
    }

    #[test]
    fn data_iso() {
        let t = teraz_iso();
        assert!(t.starts_with("20"), "{t}");
    }
}
