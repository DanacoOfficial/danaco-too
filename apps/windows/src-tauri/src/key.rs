// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src-tauri/src/key.rs
// Responsibility:   Implements key.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
//! Tożsamość urządzenia: klucz Ed25519 (kontrakt wymaga Ed25519; TPM/NCrypt nie wspiera tej krzywej) oraz deviceId,
//! nazwa i poziom nadane przy parowaniu. Całość jest jednym poświadczeniem w Menedżerze poświadczeń Windows
//! (`CredWriteW`, typ ogólny, trwałość „komputer lokalny” — dostępne tylko dla zalogowanego konta, szyfrowane przez system).
//! Poza Windows magazyn jest mockiem w pamięci (testy i budowa na Linuksie). Zgoda użytkownika przed utworzeniem i usunięciem
//! klucza to interfejs `Consent`: Windows Hello (`WindowsConsent`), a bez Hello — jawne okno potwierdzenia.

use crate::signature;
use ed25519_dalek::{Signer, SigningKey};
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

/// Nazwa poświadczenia leży w Menedżerze poświadczeń (Panel sterowania, Menedżer poświadczeń, Poświadczenia systemu Windows).
pub const CREDENTIAL_NAME: &str = "Danaco Too/device";

/// Stała zawiera nazwę poświadczenia, pod którą wersja 0.1.4 zapisywała klucz urządzenia.
pub const LEGACY_CREDENTIAL_NAME: &str = "Danaco Too/urzadzenie";

/// Funkcja przenosi poświadczenie wersji 0.1.4 do bieżącego magazynu, gdy bieżący jest pusty, i usuwa stare poświadczenie.
/// Stare pola (`klucz`, `nazwa`, `poziom`, `utworzono`) czyta struktura `Persisted` przez aliasy serde, więc klucz
/// i identyfikator urządzenia zostają zachowane, a ponowne parowanie nie jest potrzebne.
pub fn migrate_legacy(current: &dyn Store, legacy: &dyn Store) -> Result<bool, String> {
    let Some(text) = legacy.load()? else { return Ok(false) };
    if current.load()?.is_some() {
        legacy.remove()?;
        return Ok(false);
    }
    let saved: Persisted = serde_json::from_str(&text).map_err(|_| "uszkodzone poświadczenie wersji 0.1.4".to_string())?;
    key_from(&saved)?;
    current.save(&serde_json::to_string(&saved).map_err(|e| e.to_string())?)?;
    legacy.remove()?;
    Ok(true)
}

/// Cecha opisuje magazyn jednego sekretu tekstowego.
pub trait Store: Send + Sync {
    fn name(&self) -> &'static str;
    fn load(&self) -> Result<Option<String>, String>;
    fn save(&self, value: &str) -> Result<(), String>;
    fn remove(&self) -> Result<(), String>;
}

/// Mock w pamięci procesu: NIE jest ochroną. Jest przeznaczona tylko dla testów i hostów innych niż Windows.
#[derive(Default)]
pub struct MemoryStore(Mutex<Option<String>>);

impl Store for MemoryStore {
    fn name(&self) -> &'static str {
        "stub"
    }
    fn load(&self) -> Result<Option<String>, String> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn save(&self, value: &str) -> Result<(), String> {
        *self.0.lock().unwrap() = Some(value.to_string());
        Ok(())
    }
    fn remove(&self) -> Result<(), String> {
        *self.0.lock().unwrap() = None;
        Ok(())
    }
}

#[cfg(windows)]
pub struct CredentialManager {
    target: Vec<u16>,
}

#[cfg(windows)]
impl CredentialManager {
    pub fn new(name: &str) -> Self {
        Self { target: name.encode_utf16().chain(std::iter::once(0)).collect() }
    }
}

#[cfg(windows)]
impl Store for CredentialManager {
    fn name(&self) -> &'static str {
        "credential-manager"
    }

    fn load(&self) -> Result<Option<String>, String> {
        use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND};
        use windows_sys::Win32::Security::Credentials::{CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC};
        let mut credential: *mut CREDENTIALW = std::ptr::null_mut();
        // SAFETY: nazwa zakończona zerem; bufor zwalnia CredFree po skopiowaniu.
        let ok = unsafe { CredReadW(self.target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut credential) };
        if ok == 0 {
            let code = unsafe { GetLastError() };
            return if code == ERROR_NOT_FOUND { Ok(None) } else { Err(format!("Menedżer poświadczeń: odczyt nieudany (kod {code})")) };
        }
        let result = unsafe {
            let c = &*credential;
            // Puste albo bez wskaźnika poświadczenie: `from_raw_parts` z null/len=0 jest UB, więc traktujemy je jak brak.
            let bytes = if c.CredentialBlob.is_null() || c.CredentialBlobSize == 0 {
                Vec::new()
            } else {
                std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize).to_vec()
            };
            CredFree(credential as _);
            bytes
        };
        if result.is_empty() {
            // Poświadczenie istnieje, ale jest puste — tak samo bezużyteczne jak jego brak (parowanie od nowa).
            return Ok(None);
        }
        String::from_utf8(result).map(Some).map_err(|_| "Menedżer poświadczeń: uszkodzone poświadczenie".to_string())
    }

    fn save(&self, value: &str) -> Result<(), String> {
        use windows_sys::Win32::Security::Credentials::{CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};
        let mut blob = value.as_bytes().to_vec();
        if blob.len() > 2560 {
            return Err("Menedżer poświadczeń: wartość za długa".into());
        }
        let user: Vec<u16> = "Danaco Too".encode_utf16().chain(std::iter::once(0)).collect();
        let comment: Vec<u16> = "Klucz urządzenia Danaco Too (Ed25519) i identyfikator z parowania"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        // SAFETY: wszystkie wskaźniki wskazują na bufory żyjące do końca wywołania.
        let mut c: CREDENTIALW = unsafe { std::mem::zeroed() };
        c.Type = CRED_TYPE_GENERIC;
        c.TargetName = self.target.as_ptr() as *mut u16;
        c.Comment = comment.as_ptr() as *mut u16;
        c.CredentialBlobSize = blob.len() as u32;
        c.CredentialBlob = blob.as_mut_ptr();
        c.Persist = CRED_PERSIST_LOCAL_MACHINE;
        c.UserName = user.as_ptr() as *mut u16;
        let ok = unsafe { CredWriteW(&c, 0) };
        blob.iter_mut().for_each(|b| *b = 0);
        if ok == 0 {
            let code = unsafe { windows_sys::Win32::Foundation::GetLastError() };
            return Err(format!("Menedżer poświadczeń: zapis nieudany (kod {code})"));
        }
        Ok(())
    }

    fn remove(&self) -> Result<(), String> {
        use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND};
        use windows_sys::Win32::Security::Credentials::{CredDeleteW, CRED_TYPE_GENERIC};
        // SAFETY: nazwa jest zakończona zerem.
        let ok = unsafe { CredDeleteW(self.target.as_ptr(), CRED_TYPE_GENERIC, 0) };
        if ok == 0 {
            let code = unsafe { GetLastError() };
            if code != ERROR_NOT_FOUND {
                return Err(format!("Menedżer poświadczeń: usunięcie nieudane (kod {code})"));
            }
        }
        Ok(())
    }
}

pub fn default_store() -> Box<dyn Store> {
    #[cfg(windows)]
    {
        let current = CredentialManager::new(CREDENTIAL_NAME);
        // Błąd migracji nie blokuje startu: w najgorszym razie urządzenie paruje się ponownie.
        let _ = migrate_legacy(&current, &CredentialManager::new(LEGACY_CREDENTIAL_NAME));
        Box::new(current)
    }
    #[cfg(not(windows))]
    {
        Box::new(MemoryStore::default())
    }
}

/// Zgoda użytkownika przed operacją na kluczu: Windows Hello (`UserConsentVerifier`), a gdy Hello nie jest skonfigurowane —
/// jawne okno potwierdzenia systemu z komunikatem, że Hello jest niedostępne. Poza Windows — mock (testy na Linuksie).
pub trait Consent: Send + Sync {
    /// Metoda zwraca sposób potwierdzenia: `windows-hello`, `confirmation-window` albo `stub`.
    fn name(&self) -> &'static str;
    /// Blokuje do decyzji użytkownika — wołać poza wątkiem interfejsu.
    fn confirm(&self, reason: &str) -> bool;
    /// Metoda ustawia okno-rodzic dialogu (uchwyt HWND okna głównego).
    fn set_window(&self, _hwnd: isize) {}
    /// Sprawdza dostępność Hello (wołać w tle przy starcie).
    fn check(&self) {}
}

pub struct ConsentStub;

impl Consent for ConsentStub {
    fn name(&self) -> &'static str {
        "stub"
    }
    fn confirm(&self, _reason: &str) -> bool {
        true
    }
}

/// Windows Hello działa przez WinRT (`Windows.Security.Credentials.UI.UserConsentVerifier`), a dialog jest przypięty do okna aplikacji
/// (`IUserConsentVerifierInterop::RequestVerificationForWindowAsync`). Rezerwą jest `MessageBoxW` Tak/Nie z jawnym komunikatem.
#[cfg(windows)]
pub struct WindowsConsent {
    window: std::sync::atomic::AtomicIsize,
    /// 0 = nie sprawdzono, 1 = Hello dostępne, 2 = trwale niedostępne (tylko wynik `CheckAvailabilityAsync`).
    availability: std::sync::atomic::AtomicU8,
    /// Serializuje wywołania zgody: WinRT i `MessageBoxW` nie mogą biec równolegle z dwóch wątków (na przykład dwa polecenia naraz).
    gate: Mutex<()>,
}

#[cfg(windows)]
impl Default for WindowsConsent {
    fn default() -> Self {
        Self {
            window: std::sync::atomic::AtomicIsize::new(0),
            availability: std::sync::atomic::AtomicU8::new(0),
            gate: Mutex::new(()),
        }
    }
}

#[cfg(windows)]
impl WindowsConsent {
    fn hello_available(&self) -> bool {
        use std::sync::atomic::Ordering;
        use windows::Security::Credentials::UI::{UserConsentVerifier, UserConsentVerifierAvailability};
        match self.availability.load(Ordering::Relaxed) {
            1 => return true,
            2 => return false,
            _ => {}
        }
        let available = UserConsentVerifier::CheckAvailabilityAsync()
            .and_then(|o| o.join())
            .map(|a| a == UserConsentVerifierAvailability::Available)
            .unwrap_or(false);
        self.availability.store(if available { 1 } else { 2 }, Ordering::Relaxed);
        available
    }

    fn hello(&self, reason: &str) -> Result<bool, String> {
        use windows::core::{factory, HSTRING};
        use windows_future::IAsyncOperation;
        use windows::Security::Credentials::UI::{UserConsentVerificationResult, UserConsentVerifier};
        use windows::Win32::Foundation::HWND;
        use windows::Win32::System::WinRT::IUserConsentVerifierInterop;
        let message = HSTRING::from(reason);
        let hwnd = self.window.load(std::sync::atomic::Ordering::Relaxed);
        let operation: IAsyncOperation<UserConsentVerificationResult> = if hwnd != 0 {
            let interop = factory::<UserConsentVerifier, IUserConsentVerifierInterop>().map_err(|e| e.to_string())?;
            // SAFETY: uchwyt okna głównego aplikacji jest ważny przez cały czas życia procesu.
            unsafe { interop.RequestVerificationForWindowAsync(HWND(hwnd as *mut core::ffi::c_void), &message) }.map_err(|e| e.to_string())?
        } else {
            UserConsentVerifier::RequestVerificationAsync(&message).map_err(|e| e.to_string())?
        };
        Ok(operation.join().map_err(|e| e.to_string())? == UserConsentVerificationResult::Verified)
    }

    fn confirmation_window(&self, reason: &str) -> bool {
        use windows::core::HSTRING;
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_ICONQUESTION, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO};
        let content = HSTRING::from(crate::texts::template(&["deviceFeatures", "hello", "unavailable"], &[("reason", reason)]));
        let title = HSTRING::from(crate::texts::text(&["deviceFeatures", "hello", "unavailableTitle"]));
        let hwnd = self.window.load(std::sync::atomic::Ordering::Relaxed);
        let parent = (hwnd != 0).then(|| HWND(hwnd as *mut core::ffi::c_void));
        // SAFETY: napisy HSTRING żyją do końca wywołania; rodzic opcjonalny.
        unsafe { MessageBoxW(parent, &content, &title, MB_YESNO | MB_ICONQUESTION | MB_TOPMOST | MB_SETFOREGROUND) == IDYES }
    }
}

#[cfg(windows)]
impl Consent for WindowsConsent {
    fn name(&self) -> &'static str {
        match self.availability.load(std::sync::atomic::Ordering::Relaxed) {
            2 => "confirmation-window",
            _ => "windows-hello",
        }
    }
    fn confirm(&self, reason: &str) -> bool {
        // Jedna operacja zgody naraz (WinRT UserConsentVerifier i MessageBoxW nie są reentrantne).
        let _gate = self.gate.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if self.hello_available() {
            match self.hello(reason) {
                Ok(result) => return result,
                Err(_) => {
                    // Hello zgłosiło dostępność, ale to konkretne wywołanie się nie powiodło (na przykład czujnik chwilowo zajęty).
                    // NIE zapamiętujemy niedostępności na stałe — to degradowałoby wszystkie kolejne potwierdzenia do okna
                    // Tak/Nie (poziom device_password zamiast biometric). Awaryjne okno dotyczy tylko tego jednego wywołania.
                }
            }
        }
        self.confirmation_window(reason)
    }
    fn set_window(&self, hwnd: isize) {
        self.window.store(hwnd, std::sync::atomic::Ordering::Relaxed);
    }
    fn check(&self) {
        let _ = self.hello_available();
    }
}

/// Funkcja zwraca zgodę właściwą dla systemu: Windows Hello na Windows, mock gdzie indziej.
pub fn default_consent() -> Box<dyn Consent> {
    #[cfg(windows)]
    {
        Box::new(WindowsConsent::default())
    }
    #[cfg(not(windows))]
    {
        Box::new(ConsentStub)
    }
}

/// Struktura opisuje zapis w poświadczeniu (JSON). `key` to 32 bajty ziarna Ed25519 w Base64.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Persisted {
    // Aliasy czytają poświadczenie zapisane przez wersję 0.1.4 (klucz, nazwa, poziom, utworzono).
    #[serde(alias = "klucz")]
    key: String,
    #[serde(default)]
    device_id: Option<String>,
    #[serde(default, alias = "nazwa")]
    name: Option<String>,
    #[serde(default, alias = "poziom")]
    level: Option<String>,
    #[serde(default, alias = "utworzono")]
    created_at: String,
}

/// Tożsamość bez klucza prywatnego — to, co widzi interfejs.
#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PublicIdentity {
    pub public_key: String,
    pub device_id: Option<String>,
    pub name: Option<String>,
    pub level: Option<String>,
    pub created_at: String,
}

pub struct KeyStore {
    store: Box<dyn Store>,
    memory: Mutex<Option<Persisted>>,
}

fn key_from(saved: &Persisted) -> Result<SigningKey, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let raw = STANDARD.decode(&saved.key).map_err(|_| "uszkodzony klucz urządzenia".to_string())?;
    let array: [u8; 32] = raw.as_slice().try_into().map_err(|_| "uszkodzony klucz urządzenia".to_string())?;
    Ok(SigningKey::from_bytes(&array))
}

fn now_iso() -> String {
    // Bez zależności od chrono: sekundy uniksowe w zapisie ISO wystarczą do informacji „utworzono”.
    let s = signature::unix_time();
    let (days, rest) = (s / 86_400, s % 86_400);
    let (h, m, sec) = (rest / 3600, (rest % 3600) / 60, rest % 60);
    // Algorytm zamienia dni na datę (Howard Hinnant, civil_from_days).
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
    format!("{year:04}-{month:02}-{d:02}T{h:02}:{m:02}:{sec:02}Z")
}

impl KeyStore {
    pub fn new(store: Box<dyn Store>) -> Self {
        Self { store, memory: Mutex::new(None) }
    }

    pub fn protection(&self) -> &'static str {
        self.store.name()
    }

    fn saved(&self) -> Result<Option<Persisted>, String> {
        let mut memory = self.memory.lock().unwrap();
        if memory.is_none() {
            if let Some(text) = self.store.load()? {
                *memory = Some(serde_json::from_str(&text).map_err(|_| "uszkodzone poświadczenie urządzenia".to_string())?);
            }
        }
        Ok(memory.clone())
    }

    fn persist(&self, saved: Persisted) -> Result<(), String> {
        let text = serde_json::to_string(&saved).map_err(|e| e.to_string())?;
        self.store.save(&text)?;
        *self.memory.lock().unwrap() = Some(saved);
        Ok(())
    }

    pub fn exists(&self) -> bool {
        matches!(self.saved(), Ok(Some(_)))
    }

    pub fn device_id(&self) -> Option<String> {
        self.saved().ok().flatten().and_then(|z| z.device_id)
    }

    pub fn identity(&self) -> Result<Option<PublicIdentity>, String> {
        let Some(z) = self.saved()? else { return Ok(None) };
        let k = key_from(&z)?;
        Ok(Some(PublicIdentity {
            public_key: signature::base64(k.verifying_key().as_bytes()),
            device_id: z.device_id,
            name: z.name,
            level: z.level,
            created_at: z.created_at,
        }))
    }

    /// Wczytuje klucz albo tworzy nowy (pierwsze parowanie) i zapisuje go w magazynie. Cały cykl „sprawdź → wygeneruj →
    /// zapisz” biegnie pod jednym zamkiem `memory`, więc dwa równoległe wywołania nie wygenerują dwóch różnych kluczy
    /// (drugie zobaczyłoby klucz zapisany przez pierwsze dopiero po zwolnieniu zamka).
    pub fn get_or_create(&self) -> Result<SigningKey, String> {
        let mut memory = self.memory.lock().unwrap();
        if memory.is_none() {
            if let Some(text) = self.store.load()? {
                *memory = Some(serde_json::from_str(&text).map_err(|_| "uszkodzone poświadczenie urządzenia".to_string())?);
            }
        }
        if let Some(z) = memory.as_ref() {
            return key_from(z);
        }
        let key = SigningKey::generate(&mut OsRng);
        let saved = Persisted {
            key: signature::base64(&key.to_bytes()),
            device_id: None,
            name: None,
            level: None,
            created_at: now_iso(),
        };
        let text = serde_json::to_string(&saved).map_err(|e| e.to_string())?;
        self.store.save(&text)?;
        *memory = Some(saved);
        Ok(key)
    }

    pub fn public_b64(&self) -> Result<String, String> {
        Ok(signature::base64(self.get_or_create()?.verifying_key().as_bytes()))
    }

    /// Zapamiętuje wynik parowania (deviceId, nazwa, poziom) obok klucza.
    pub fn set_device(&self, device_id: Option<String>, name: Option<String>, level: Option<String>) -> Result<(), String> {
        let mut z = self.saved()?.ok_or("Brak klucza urządzenia")?;
        z.device_id = device_id;
        z.name = name;
        z.level = level;
        self.persist(z)
    }

    pub fn sign(&self, text: &[u8]) -> Result<String, String> {
        let z = self.saved()?.ok_or("Brak klucza urządzenia")?;
        Ok(signature::base64(&key_from(&z)?.sign(text).to_bytes()))
    }

    /// Usunięcie klucza (odwołanie parowania) — wywołujący odpowiada za zgodę użytkownika.
    pub fn remove(&self) -> Result<(), String> {
        self.store.remove()?;
        *self.memory.lock().unwrap() = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signature, Verifier};

    #[test]
    fn key_is_persistent_and_signature_verifies() {
        let store = KeyStore::new(Box::new(MemoryStore::default()));
        assert!(!store.exists());
        assert_eq!(store.identity().unwrap(), None);
        let pub1 = store.public_b64().unwrap();
        assert!(store.exists());
        assert_eq!(pub1, store.public_b64().unwrap(), "ten sam klucz po ponownym wczytaniu");
        let signature_b64 = store.sign(b"text").unwrap();
        use base64::{engine::general_purpose::STANDARD, Engine};
        let pk = ed25519_dalek::VerifyingKey::from_bytes(&STANDARD.decode(&pub1).unwrap().try_into().unwrap()).unwrap();
        let sig = Signature::from_slice(&STANDARD.decode(signature_b64).unwrap()).unwrap();
        assert!(pk.verify(b"text", &sig).is_ok());
        assert!(pk.verify(b"other", &sig).is_err());
    }

    #[test]
    fn device_is_saved_in_store_and_returns_after_reload() {
        let store = std::sync::Arc::new(MemoryStore::default());
        struct SharedStore(std::sync::Arc<MemoryStore>);
        impl Store for SharedStore {
            fn name(&self) -> &'static str {
                "test"
            }
            fn load(&self) -> Result<Option<String>, String> {
                self.0.load()
            }
            fn save(&self, w: &str) -> Result<(), String> {
                self.0.save(w)
            }
            fn remove(&self) -> Result<(), String> {
                self.0.remove()
            }
        }
        let a = KeyStore::new(Box::new(SharedStore(store.clone())));
        let public_key = a.public_b64().unwrap();
        a.set_device(Some("dev-1".into()), Some("PC".into()), Some("full".into())).unwrap();
        let b = KeyStore::new(Box::new(SharedStore(store.clone())));
        let t = b.identity().unwrap().unwrap();
        assert_eq!(t.public_key, public_key);
        assert_eq!(t.device_id.as_deref(), Some("dev-1"));
        assert_eq!(t.level.as_deref(), Some("full"));
        assert!(t.created_at.ends_with('Z') && t.created_at.len() == 20);
        assert!(!store.load().unwrap().unwrap().contains(&public_key), "w magazynie jest ziarno, nie klucz publiczny");
        b.remove().unwrap();
        assert!(!b.exists());
        assert_eq!(store.load().unwrap(), None);
    }

    #[test]
    fn get_or_create_is_atomic_under_concurrent_calls() {
        // Dwa wątki na tym samym składzie wołają get_or_create naraz — mają dostać ten sam klucz (jedno utworzenie),
        // nie dwa różne. Powtarzamy, bo wyścig jest probabilistyczny.
        use std::sync::Arc;
        for _ in 0..50 {
            let store = Arc::new(KeyStore::new(Box::new(MemoryStore::default())));
            let a = Arc::clone(&store);
            let b = Arc::clone(&store);
            let ha = std::thread::spawn(move || a.public_b64().unwrap());
            let hb = std::thread::spawn(move || b.public_b64().unwrap());
            assert_eq!(ha.join().unwrap(), hb.join().unwrap(), "oba wątki muszą widzieć ten sam klucz");
        }
    }

    #[test]
    fn rfc8032_test_vector_1() {
        // Test używa wektora RFC 8032 §7.1, TEST 1: pusta wiadomość.
        let sk: [u8; 32] = [
            0x9d, 0x61, 0xb1, 0x9d, 0xef, 0xfd, 0x5a, 0x60, 0xba, 0x84, 0x4a, 0xf4, 0x92, 0xec, 0x2c, 0xc4, 0x44, 0x49, 0xc5,
            0x69, 0x7b, 0x32, 0x69, 0x19, 0x70, 0x3b, 0xac, 0x03, 0x1c, 0xae, 0x7f, 0x60,
        ];
        let signature = SigningKey::from_bytes(&sk).sign(b"").to_bytes();
        assert_eq!(&signature[..8], &[0xe5, 0x56, 0x43, 0x00, 0xc3, 0x60, 0xac, 0x72]);
    }

    #[test]
    fn legacy_credential_moves_to_current_store() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let current = MemoryStore::default();
        let legacy = MemoryStore::default();
        assert_eq!(migrate_legacy(&current, &legacy), Ok(false));
        let legacy_json = format!(
            r#"{{"klucz":"{}","deviceId":"d-1","nazwa":"Laptop","poziom":"full","utworzono":"2026-10-01T10:00:00Z"}}"#,
            STANDARD.encode([7u8; 32])
        );
        legacy.save(&legacy_json).unwrap();
        assert_eq!(migrate_legacy(&current, &legacy), Ok(true));
        assert_eq!(legacy.load().unwrap(), None, "stary wpis usunięty");
        let migrated = current.load().unwrap().expect("wpis w nowym magazynie");
        let p: Persisted = serde_json::from_str(&migrated).unwrap();
        assert_eq!(p.device_id.as_deref(), Some("d-1"));
        assert_eq!(p.name.as_deref(), Some("Laptop"));
    }

    #[test]
    fn current_credential_wins_over_legacy() {
        let current = MemoryStore::default();
        current.save(r#"{"key":"bm93eQ=="}"#).unwrap();
        let legacy = MemoryStore::default();
        legacy.save(r#"{"klucz":"c3Rhcnk="}"#).unwrap();
        assert_eq!(migrate_legacy(&current, &legacy), Ok(false));
        assert_eq!(current.load().unwrap().as_deref(), Some(r#"{"key":"bm93eQ=="}"#));
        assert_eq!(legacy.load().unwrap(), None);
    }

    #[test]
    fn data_iso() {
        let t = now_iso();
        assert!(t.starts_with("20"), "{t}");
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
