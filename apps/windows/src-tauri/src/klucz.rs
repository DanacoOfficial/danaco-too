//! Klucz urządzenia Ed25519 (kontrakt wymaga Ed25519; TPM/NCrypt nie wspiera tej krzywej).
//! Klucz prywatny jest zapieczętowany przez `Protector`: na Windows DPAPI (powiązanie z kontem użytkownika),
//! gdzie indziej atrapa (tylko testy i budowa na Linuksie). Zgoda użytkownika (Windows Hello) to osobny interfejs
//! `Zgoda` — w tej fazie atrapa, patrz raport C3.

use crate::podpis;
use ed25519_dalek::{Signer, SigningKey};
use rand_core::OsRng;
use std::path::PathBuf;

pub trait Protector: Send + Sync {
    fn nazwa(&self) -> &'static str;
    fn seal(&self, dane: &[u8]) -> Result<Vec<u8>, String>;
    fn open(&self, dane: &[u8]) -> Result<Vec<u8>, String>;
}

/// Atrapa: odwracalne zaciemnienie, NIE jest ochroną. Tylko hosty inne niż Windows i testy.
pub struct Atrapa;

impl Protector for Atrapa {
    fn nazwa(&self) -> &'static str {
        "atrapa"
    }
    fn seal(&self, dane: &[u8]) -> Result<Vec<u8>, String> {
        Ok(dane.iter().map(|b| b ^ 0x5A).collect())
    }
    fn open(&self, dane: &[u8]) -> Result<Vec<u8>, String> {
        self.seal(dane)
    }
}

#[cfg(windows)]
pub struct Dpapi;

#[cfg(windows)]
impl Dpapi {
    fn przetworz(dane: &[u8], szyfruj: bool) -> Result<Vec<u8>, String> {
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB};
        let wejscie = CRYPT_INTEGER_BLOB { cbData: dane.len() as u32, pbData: dane.as_ptr() as *mut u8 };
        let mut wyjscie = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        // SAFETY: struktury żyją przez wywołanie; bufor wyjściowy zwalniamy LocalFree po skopiowaniu.
        let ok = unsafe {
            if szyfruj {
                CryptProtectData(&wejscie, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), 0, &mut wyjscie)
            } else {
                CryptUnprotectData(&wejscie, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), 0, &mut wyjscie)
            }
        };
        if ok == 0 {
            return Err("DPAPI odmówiło operacji na kluczu urządzenia".into());
        }
        let wynik = unsafe { std::slice::from_raw_parts(wyjscie.pbData, wyjscie.cbData as usize).to_vec() };
        unsafe { LocalFree(wyjscie.pbData as _) };
        Ok(wynik)
    }
}

#[cfg(windows)]
impl Protector for Dpapi {
    fn nazwa(&self) -> &'static str {
        "dpapi"
    }
    fn seal(&self, dane: &[u8]) -> Result<Vec<u8>, String> {
        Self::przetworz(dane, true)
    }
    fn open(&self, dane: &[u8]) -> Result<Vec<u8>, String> {
        Self::przetworz(dane, false)
    }
}

pub fn domyslny_protector() -> Box<dyn Protector> {
    #[cfg(windows)]
    {
        Box::new(Dpapi)
    }
    #[cfg(not(windows))]
    {
        Box::new(Atrapa)
    }
}

/// Zgoda użytkownika przed operacją na kluczu (Windows Hello, `UserConsentVerifier`). Interfejs z atrapą.
pub trait Zgoda: Send + Sync {
    fn nazwa(&self) -> &'static str;
    fn potwierdz(&self, powod: &str) -> bool;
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

pub struct SkladKlucza {
    sciezka: PathBuf,
    protector: Box<dyn Protector>,
}

impl SkladKlucza {
    pub fn nowy(sciezka: PathBuf, protector: Box<dyn Protector>) -> Self {
        Self { sciezka, protector }
    }

    pub fn ochrona(&self) -> &'static str {
        self.protector.nazwa()
    }

    pub fn istnieje(&self) -> bool {
        self.sciezka.exists()
    }

    fn wczytaj(&self) -> Result<SigningKey, String> {
        let zapieczetowane = std::fs::read(&self.sciezka).map_err(|e| format!("odczyt klucza: {e}"))?;
        let surowy = self.protector.open(&zapieczetowane)?;
        let tablica: [u8; 32] = surowy.as_slice().try_into().map_err(|_| "uszkodzony plik klucza".to_string())?;
        Ok(SigningKey::from_bytes(&tablica))
    }

    /// Wczytuje klucz albo tworzy nowy (pierwsze parowanie).
    pub fn pobierz_lub_utworz(&self) -> Result<SigningKey, String> {
        if self.istnieje() {
            return self.wczytaj();
        }
        let klucz = SigningKey::generate(&mut OsRng);
        let zapieczetowane = self.protector.seal(&klucz.to_bytes())?;
        if let Some(katalog) = self.sciezka.parent() {
            std::fs::create_dir_all(katalog).map_err(|e| format!("katalog klucza: {e}"))?;
        }
        std::fs::write(&self.sciezka, zapieczetowane).map_err(|e| format!("zapis klucza: {e}"))?;
        Ok(klucz)
    }

    pub fn publiczny_b64(&self) -> Result<String, String> {
        Ok(podpis::base64(self.pobierz_lub_utworz()?.verifying_key().as_bytes()))
    }

    pub fn podpisz(&self, tekst: &[u8]) -> Result<String, String> {
        Ok(podpis::base64(&self.wczytaj()?.sign(tekst).to_bytes()))
    }

    /// Usunięcie klucza (odwołanie parowania) — wywołujący odpowiada za zgodę użytkownika.
    pub fn usun(&self) -> Result<(), String> {
        if self.istnieje() {
            std::fs::remove_file(&self.sciezka).map_err(|e| format!("usunięcie klucza: {e}"))?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod testy {
    use super::*;
    use ed25519_dalek::{Signature, Verifier};

    fn katalog(nazwa: &str) -> PathBuf {
        let k = std::env::temp_dir().join(format!("too-test-{nazwa}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&k);
        k
    }

    #[test]
    fn klucz_jest_trwaly_i_podpis_sie_weryfikuje() {
        let k = katalog("klucz");
        let sklad = SkladKlucza::nowy(k.join("klucz.bin"), Box::new(Atrapa));
        assert!(!sklad.istnieje());
        let pub1 = sklad.publiczny_b64().unwrap();
        assert!(sklad.istnieje());
        assert_eq!(pub1, sklad.publiczny_b64().unwrap(), "ten sam klucz po ponownym wczytaniu");
        let podpis_b64 = sklad.podpisz(b"tekst").unwrap();
        use base64::{engine::general_purpose::STANDARD, Engine};
        let pk = ed25519_dalek::VerifyingKey::from_bytes(&STANDARD.decode(&pub1).unwrap().try_into().unwrap()).unwrap();
        let sig = Signature::from_slice(&STANDARD.decode(podpis_b64).unwrap()).unwrap();
        assert!(pk.verify(b"tekst", &sig).is_ok());
        assert!(pk.verify(b"inny", &sig).is_err());
        let _ = std::fs::remove_dir_all(k);
    }

    #[test]
    fn plik_klucza_nie_zawiera_surowego_klucza() {
        let k = katalog("zaciemnienie");
        let sklad = SkladKlucza::nowy(k.join("klucz.bin"), Box::new(Atrapa));
        let klucz = sklad.pobierz_lub_utworz().unwrap();
        let plik = std::fs::read(k.join("klucz.bin")).unwrap();
        assert_ne!(plik, klucz.to_bytes().to_vec());
        sklad.usun().unwrap();
        assert!(!sklad.istnieje());
        let _ = std::fs::remove_dir_all(k);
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
}
