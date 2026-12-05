<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/architecture/credential-store.md -->
<!-- Responsibility:   Documents credential-store.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Dostępy — magazyn poświadczeń Danaco Too

Moduł „Dostępy” to magazyn poświadczeń Danaco Official (jedynego użytkownika systemu). Wpisuje on poświadczenie **raz** w
ustawieniach aplikacji — po biometrii albo haśle urządzenia — a asystent używa go w jego imieniu **aż do odwołania**, tak jak
menedżer haseł z automatycznym użyciem. Moduł mieszka w rdzeniu (`services/core`), klienci (Android, Windows, rozszerzenie)
pokazują tylko ekran „Ustawienia → Dostępy”.

## 1. Rodzaje dostępów

Schemat jest rozszerzalny: `kind` to tekst, a rodzaje i ich pola waliduje kod (`danaco_too.accesses.KINDS`). Nowy rodzaj =
nowy walidator + wpis w `ALLOWED_TARGETS` brokera + procedura w `Sprawdzacz`; migracja nie jest potrzebna.

| `kind` | `name` | `secret` (tylko przy dodaniu) | Jawny `scope` w odpowiedziach | „Sprawdź” |
|---|---|---|---|---|
| `mail_app_password` | nazwa skrzynki Stalwart: `dnaharnowicz`, `dnaharnowicz-com`, `dnaharnowicz-nah` | `password`, `user?` (domyślnie nazwa skrzynki) | `{mailbox}` | logowanie JMAP |
| `computer_tunnel` | nazwa komputera | `host`, `user`, `port?` (22) i dokładnie jedno z: `privateKey` albo `password` | `{host, user, port, auth: key\|password}` | `ssh … true` |
| `server_sudo` | nazwa serwera (`danaco-nexus`, `danaco-kvm-gra2`) | `password`, `server?` (= `name`), `sshTarget?` (alias SSH) | `{server, sshTarget?}` | `sudo -n true` przez SSH, a gdy sudo wymaga hasła — `sudo -S` z hasłem z magazynu poświadczeń |
| `session_password` | nazwa sesji / etykieta | `password` | `{}` | odczyt i odszyfrowanie wartości |

Unikalność: jeden **aktywny** dostęp danego rodzaju o danej nazwie (po odwołaniu można dodać ten sam ponownie).

## 2. Przechowywanie i bezpieczeństwo

- Tabela `credentials` (migracja `012_access_vault.sql`): `id`, `kind`, `name`, `scope`, `encrypted_payload`, `created_at`,
  `created_by`, `revoked_at`, `last_used_at`.
- `encrypted_payload` = AES-256-GCM: bajt wersji `0x01` ‖ nonce 12 B ‖ szyfrogram z tagiem; dane dodatkowe uwierzytelnione
  `id|kind|name`, więc wartości nie da się podmienić między wierszami.
- Klucz: `/etc/danaco/secrets/danaco-too/credentials.key` (Base64, 32 bajty, `0640 root:danaco-too`). Tworzy go
  `python -m danaco_too.admin init-credentials-key` (jako root; istniejącego klucza nigdy nie nadpisuje — utrata klucza =
  utrata zapisanych dostępów). Bez klucza usługa działa, lista jest dostępna, a dodanie i użycie zwracają `E_CREDENTIAL_KEY_UNAVAILABLE`.
- Wartości **nigdy** nie trafiają do odpowiedzi API, zdarzeń, dziennika technicznego ani audytu (audyt: id, rodzaj, nazwa,
  cel, wynik). Klucze `secret`, `password`, `privateKey`, `passphrase`, `confirmation` są maskowane w `redact.py`.
- Odwołanie jest natychmiastowe i nieodwracalne: `revoked_at` + nadpisanie `encrypted_payload` pustą wartością. Odwołany dostęp
  nie wraca do zapasu `mail.env` (zapas działa tylko, gdy w magazynie poświadczeń **nigdy** nie było dostępu o tej nazwie).

## 3. Potwierdzenie krytyczne (dodanie)

Dodanie dostępu to działanie `critical` (`access.add`): wymaga urządzenia `full` i pola `confirmation` w ciele żądania.
Klient składa je **po biometrii albo haśle urządzenia**. Uwaga: dziś `confirmation` podpisuje zwykły klucz Ed25519 urządzenia
(ten sam, którym klient podpisuje każde żądanie), a biometria jest wyłącznie bramką interfejsu klienta, a nie własnością
klucza. Rdzeń nie ma więc dowodu, że biometria faktycznie odbyła się na urządzeniu; sprzętowe związanie klucza z biometrią
to osobne ustalenie („Android: confirmation zwykłym kluczem, biometria tylko w UI”), odłożone:

```
confirmation = { "method": "biometric" | "device_password", "signedAt": <czas Unix s>, "signature": <Base64 Ed25519> }
podpisywany tekst (UTF-8, znaki nowego wiersza):
  DANACO-TOO-CONFIRM-V1
  <deviceId>
  access.add
  <SHA-256 (hex) kanonicznego ciała bez pola confirmation>
  <signedAt>
```

Wymóg dotyczy każdego działania poziomu `critical`. Dekorator `route` (api.py) wymusza `confirmation` dla każdej trasy
o tym poziomie (dziś `access.add`), a `memory.delete_hard` sprawdza je w handlerze `DELETE /api/memory/{id}?hard=1`, bo
działanie twarde wybiera dopiero parametr zapytania. Dla usunięcia twardego `confirmation` jest w ciele JSON żądania DELETE
(typ `MemoryDeleteRequest`), a podpis obejmuje działanie `memory.delete_hard` i kanoniczne ciało `{"id": "<id entry>", "hard": true}`.
Działanie systemowe `exec.run` (wykonanie polecenia na serwerze albo komputerze) jest `critical`, ale nie ma trasy HTTP:
zadania `exec.*` zakłada tylko rdzeń, a klient nie może ich zlecić przez `POST /api/queue` (`E_FORBIDDEN`); każde wykonanie
zostawia w audycie wpisy `exec.run` (start i koniec, skrót SHA-256 polecenia, bez jego treści).

`device.revoke` jest działaniem poziomu `change` (urządzenie `full`), **bez** potwierdzenia, tak jak `access.revoke`:
natychmiastowe odcięcie skradzionego urządzenia nie może czekać na biometrię. Odwołanie anuluje oczekujące i zaplanowane
zadania urządzenia oraz zatwierdzone przez nie, a otwarte szkice poczty z tych zadań ustawia na `cancelled`.
Zmiana autonomii na poziom 3 (`autonomy.level3`, `critical`) nadal jest odrzucana, dopóki potwierdzenie nie obejmie tej ścieżki.

Kanoniczne ciało: JSON z posortowanymi kluczami, bez spacji, UTF-8, `ensure_ascii=false`. Okno ważności ±120 s
(`credential_confirmation_window_s`). Potwierdzenie wiąże działanie i treść — nie da się go użyć do innego żądania. Brak, zła
metoda, nieaktualny czas albo zły podpis = `E_CONFIRMATION_REQUIRED` (403). Odwołanie, sprawdzenie i lista nie wymagają
potwierdzenia (odwołanie ma być natychmiastowe), ale wymagają urządzenia `full` (rozszerzenie przeglądarki nie ma dostępu).

## 4. API (kontrakt 0.2.0, dodatkowe typy i zdarzenia)

| Komenda (`type`) | Trasa | Ładunek i odpowiedź | Poziom |
|---|---|---|---|
| `access.list` | `GET /api/credentials` | `Empty` i `CredentialList` | read |
| `access.add` | `POST /api/credentials` | `CredentialCreate` i `CredentialInfo` (201) | **critical** |
| `access.revoke` | `DELETE /api/credentials/{id}` | `Empty` i `CredentialInfo` (idempotentne) | change |
| `access.check` | `POST /api/credentials/{id}/verify` | `Empty` i `CredentialCheckResult` | change |
| `access.changed` (zdarzenie) | strumień zdarzeń | `CredentialInfo` | — |

`CredentialInfo`: `id`, `kind`, `name`, `scope`, `state` (`active` / `revoked`), `createdAt`, `revokedAt?`, `lastUsedAt?`.
`CredentialCheckResult`: `id`, `ok`, `mode` (`jmap`, `ssh`, `sudo_nopasswd`, `sudo_password`, `stored` albo `failed`), `reason?`
(`auth_failed`, `unreachable`, `ssh_failed`, `sudo_failed`, `timeout`), `checkedAt`.

Kody błędów: `E_CONFIRMATION_REQUIRED` (403), `E_CREDENTIAL_REVOKED` (409 — sprawdzenie albo użycie odwołanego),
`E_CREDENTIAL_KEY_UNAVAILABLE` (503), a także `E_BAD_REQUEST` (zły `kind`, nazwa lub `secret` — komunikat wymienia tylko nazwy pól),
`E_CONFLICT` (aktywny duplikat), `E_NOT_FOUND`, `E_FORBIDDEN` (urządzenie `browser`).

## 5. Broker uprawnień i adaptery

`privilege_broker.py` jest jedyną drogą od magazynu poświadczeń do procesu wykonującego zadanie:

- poświadczenie wydawane jest tylko na zadeklarowany cel (`mail.jmap`, `exec.computer`, `exec.server`, `session.unlock`,
  `credential.check`) dozwolony dla rodzaju; inny cel = `E_FORBIDDEN` i wpis audytu;
- sekret trafia do procesu przez stdin albo plik tymczasowy `0600` w katalogu `0700` (klucz SSH, hasło, skrypt `SSH_ASKPASS`),
  nadpisywany zerami i kasowany po użyciu (także po błędzie); nigdy przez argv ani zmienne środowiska;
- każde wydanie: `last_used_at` + wpis audytu `credential.use` (aktor, rodzaj, nazwa, cel — bez wartości);
- wyjście procesu jest czyszczone z wartości sekretów, zanim wróci do wywołującego.

Adapter poczty (`integrations/wiring.py`) bierze hasła skrzynek z magazynu poświadczeń; zapas `mail.env` tylko dla skrzynek, których nigdy nie
dodano do magazynu poświadczeń. Adapter wykonawczy (`executor.py`, worker) obsługuje zadania kolejki `exec.server`
(`{"server","command":[…],"sudo":bool}`) i `exec.computer` (`{"computer","command":[…]}`); polecenie to lista argumentów.
Nazwa serwera musi pasować do `^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$` i mieć aktywny wpis `server_sudo` w magazynie poświadczeń (także bez `sudo`);
cel `ssh` jest poprzedzony `--`, a `ProxyCommand` i `LocalCommand` są wyłączone. Zadanie założone przez odwołane urządzenie
nie wykona się (`E_DEVICE_REVOKED`, wpis audytu `exec.run` z wynikiem `denied`).

## 6. Ekran „Ustawienia → Dostępy”

Wspólny dla Androida i Windowsa (rozszerzenie przeglądarki ekranu nie pokazuje — poziom `browser`).

**Lista.** Karty pogrupowane według rodzaju (Poczta, Komputer, Serwery, Sesje). Karta: nazwa, ikona rodzaju, jawny zakres
(na przykład `admin@computer`, `danaco-nexus`), stan, „Ostatnie użycie: …” albo „Jeszcze nie użyto”. Wartości sekretów nigdy nie są
pokazywane ani odczytywalne — po dodaniu nie ma „pokaż hasło”. Odwołane dostępy: szara karta „Odwołany <data>”, bez akcji, na
końcu listy, zwijane.

**Stany karty:** `Aktywny` (zielony), `Sprawdzanie…` (wskaźnik), `Działa` (po udanym sprawdzeniu, z trybem), `Błąd` (czerwony,
z powodem), `Odwołany` (szary).

**Formularz „Dodaj dostęp”** (przycisk „+”, wybór rodzaju):

| Rodzaj | Pola |
|---|---|
| Poczta | skrzynka (lista: dnaharnowicz, dnaharnowicz-com, dnaharnowicz-nah + „inna”), hasło aplikacji, konto (opcjonalnie) |
| Komputer | nazwa, adres, użytkownik, port (22), przełącznik „Klucz SSH / Hasło”, klucz (wklej albo wybierz plik) lub hasło |
| Serwer (sudo) | serwer (danaco-nexus, danaco-kvm-gra2), hasło sudo, alias SSH (opcjonalnie) |
| Sesja Code CLI | etykieta sesji, hasło odblokowujące |

Zapis: przycisk „Zapisz”, następnie systemowy monit biometrii (albo hasła urządzenia), następnie klient podpisuje `confirmation` i wysyła
`POST /api/credentials`, następnie po sukcesie pola formularza są zerowane, a karta pojawia się na liście. Po zapisie klient proponuje
„Sprawdzić teraz?”.

**„Sprawdź”** (przycisk na karcie): `POST /api/credentials/{id}/verify`, wynik w komunikacie karty.
**„Odwołaj”**: potwierdzenie „Odwołać dostęp <nazwa>? Asystent natychmiast przestanie go używać, a wartość zostanie
nieodwracalnie usunięta.”, następnie `DELETE /api/credentials/{id}`; bez biometrii (odwołanie ma być natychmiastowe).

**Komunikaty (po polsku):**

| Sytuacja | Komunikat |
|---|---|
| zapisano | „Dostęp zapisany w magazynie poświadczeń.” |
| odrzucone potwierdzenie (`E_CONFIRMATION_REQUIRED`) | „Potwierdź biometrią lub hasłem urządzenia, aby zapisać dostęp.” |
| duplikat (`E_CONFLICT`) | „Aktywny dostęp o tej nazwie już istnieje. Odwołaj go najpierw.” |
| błędne pola (`E_BAD_REQUEST`) | „Sprawdź pola: <nazwy>.” |
| brak klucza (`E_CREDENTIAL_KEY_UNAVAILABLE`) | „Magazyn poświadczeń jest niedostępny na serwerze (brak klucza). Zgłoś administratorowi.” |
| sprawdzenie OK | „Działa: logowanie JMAP.” / „Działa: połączenie SSH.” / „Działa: sudo bez hasła.” / „Działa: hasło sudo poprawne.” / „Wartość odczytana poprawnie.” |
| sprawdzenie — `auth_failed` | „Serwer odrzucił hasło.” |
| sprawdzenie — `unreachable` / `ssh_failed` | „Brak połączenia z serwerem (SSH).” |
| sprawdzenie — `sudo_failed` | „Hasło sudo jest nieprawidłowe.” |
| sprawdzenie — `timeout` | „Przekroczono czas oczekiwania.” |
| odwołano | „Dostęp odwołany. Wartość usunięto z magazynu poświadczeń.” |
| próba użycia odwołanego (`E_CREDENTIAL_REVOKED`) | „Ten dostęp jest odwołany.” |

Zdarzenie `access.changed` odświeża kartę na wszystkich sparowanych urządzeniach `full`.

## 7. Wdrożenie

1. `python -m danaco_too.admin init-credentials-key` (root; tworzy `credentials.key` 0640 root:danaco-too).
2. Migracja `012_access_vault` (`python -m danaco_too.migrate up`); rola aplikacji potrzebuje `SELECT, INSERT, UPDATE` na `credentials`.
3. Nowe wydanie rdzenia i restart `danaco-too.service`; worker (`danaco-too-worker.service`) pobiera `exec.*` po restarcie.
4. Kopie zapasowe bazy zawierają tylko zaszyfrowane wartości; klucz ma własną kopię poza bazą (inaczej odtworzenie bazy nie
   odzyska dostępów).

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
