<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
# Integracje rdzenia

Moduł `danaco_too.integrations` w `services/core` oraz worker `danaco_too_worker` w `services/worker`.

## Konfiguracja (zmienne; wartości sekretów tylko w `environment.env` / `mail.env` o prawach 0600)

| Zmienna | Znaczenie | Domyślnie |
|---|---|---|
| `DANACO_TOO_JMAP_URL` | adres Stalwart JMAP | `http://127.0.0.1:2580` |
| `DANACO_TOO_MAIL_MAILBOXES` | lista JSON skrzynek | `["dnaharnowicz","dnaharnowicz-com","dnaharnowicz-nah"]` |
| `DANACO_TOO_MAIL_PASSWORD_<SKRZYNKA>` | hasło aplikacji skrzynki (nazwa wielkimi literami, `-` → `_`) | wspólne `DANACO_TOO_MAIL_PASSWORD` |
| `DANACO_TOO_MAIL_USER_<SKRZYNKA>` | konto JMAP | nazwa skrzynki |
| `DANACO_TOO_MAIL_ENV_FILE` | plik `mail.env` w formacie `EnvironmentFile` | — |
| `DANACO_TOO_CALDAV_URL`, `_USER`, `_PASSWORD` | kalendarz CalDAV (kolekcja) | pusto = kalendarz wyłączony |
| `DANACO_TOO_KNOWN_SENDERS`, `DANACO_TOO_OWN_DOMAINS` | listy JSON nadawców znanych i domen własnych | — / `danaco-group.pl`, `danaco.pl` |
| `DANACO_TOO_REPLY_DELAY_LEVEL2_S`, `_LEVEL3_S` | opóźnienie wysyłki (okno „cofnij”) | 300 / 60 |
| `DANACO_TOO_INTEGRATIONS_SYNC_INTERVAL_S` | odstęp planisty | 300 |
| `DANACO_TOO_MIN_CONFIDENCE` | próg pewności klasyfikacji | 0,7 |

Model (klasyfikator, szkice) działa tylko przy `DANACO_TOO_MODEL_MODE=cli`: miejsca `danaco-too/classifier` i `danaco-too/drafter` (bez narzędzi, wariant B);
bez modelu działają reguły i szablony.

## Zasady (egzekwowane w kodzie)

- Treść wiadomości i SMS jest danymi: do modelu trafia w bloku `<dane-zewnetrzne>`, osobno od instrukcji; wyjście przechodzi `policy.sprawdz_wyjscie_modelu`
  (pola `tool`, `action` itp. = odrzucenie jako `injection_suspected`); proces modelu nie ma narzędzi.
- Kategorie bez odpowiedzi (kod w `mail.KATEGORIE_BEZ_ODPOWIEDZI`, niezależnie od `autonomy_settings`): klienci i sprawy prawne, finanse, zobowiązania,
  kody i hasła (treści nie zapisujemy), spam, nadawca nieznany, pewność < 0,7. Model nie może poluzować kategorii ścisłej z reguł.
- Poziomy: 0 — tylko podsumowanie; 1 — szkic czeka na zatwierdzenie (`jobs.state = pending_approval`, `/api/kolejka/{id}/zatwierdz`);
  2–3 — zadanie `mail.send` z opóźnieniem (2: 300 s, 3: 60 s), cofnięcie = odrzucenie zadania, treść z etykietą „Odpowiedź przygotował asystent Danaco Official”.
- Przy wysyłce zasady są sprawdzane ponownie (zmiana poziomu lub blokada w międzyczasie → szkic `blocked`, wpis audytu `blocked:policy`).

## Trasy (kontrakt `contracts/contract.json`)

`GET /api/poczta` · `POST /api/poczta/odswiez` · `POST /api/poczta/{id}/szkic` · `GET /api/poczta/szkice` · `GET /api/kalendarz` · `POST /api/kalendarz/odswiez` ·
`POST /api/kalendarz/propozycja` · `GET /api/kontekst` · `POST /api/telefon/zdarzenia` (tylko urządzenie z Androidem). Błąd usługi zewnętrznej: `E_INTEGRATION_UNAVAILABLE` (503).
Powiadomienia (`notify.created`, rodzaje `mail`, `phone`, `job`) z procesów poza API przechodzą przez tabelę `outbox` (kanał `notify`) i przekaźnik w rdzeniu.

## Migracje

`0010-poczta` (`mail_messages`, `mail_drafts`), `0011-kalendarz-telefon` (`calendar_events`, `phone_events`).
