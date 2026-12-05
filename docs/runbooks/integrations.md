<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/runbooks/integrations.md -->
<!-- Responsibility:   Documents integrations.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Integracje rdzenia

Moduł `danaco_too.integrations` w `services/core` oraz worker `danaco_too_worker` w `services/worker`.

## Konfiguracja (zmienne; wartości sekretów tylko w `environment.env` / `mail.env` o prawach 0600)

| Zmienna | Znaczenie | Domyślnie |
|---|---|---|
| `DANACO_TOO_JMAP_URL` | adres Stalwart JMAP | `http://127.0.0.1:2580` |
| `DANACO_TOO_MAIL_MAILBOXES` | lista JSON skrzynek | `["dnaharnowicz","dnaharnowicz-com","dnaharnowicz-nah"]` |
| `DANACO_TOO_MAIL_PASSWORD_<MAILBOX>` | hasło aplikacji skrzynki (nazwa wielkimi literami, `-` i `_`) | wspólne `DANACO_TOO_MAIL_PASSWORD` |
| `DANACO_TOO_MAIL_USER_<MAILBOX>` | konto JMAP | nazwa skrzynki |
| `DANACO_TOO_MAIL_ENV_FILE` | plik `mail.env` w formacie `EnvironmentFile` | — |
| `DANACO_TOO_CALDAV_URL`, `_USER`, `_PASSWORD` | kalendarz CalDAV (kolekcja) | pusto = kalendarz wyłączony |
| `DANACO_TOO_KNOWN_SENDERS`, `DANACO_TOO_OWN_DOMAINS` | listy JSON nadawców znanych i domen własnych | — / `danaco-group.pl`, `danaco.pl` |
| `DANACO_TOO_INTEGRATIONS_SYNC_INTERVAL_S` | odstęp planisty | 300 |
| `DANACO_TOO_MIN_CONFIDENCE` | próg pewności klasyfikacji | 0,7 |

Model (klasyfikator, szkice) działa tylko przy `DANACO_TOO_MODEL_MODE=cli`: miejsca `danaco-too/classifier` i `danaco-too/drafter` (bez narzędzi, wariant B);
bez modelu działają reguły i szablony.

## Zasady (egzekwowane w kodzie)

- Treść wiadomości i SMS jest danymi: do modelu trafia w bloku `<<EXTERNAL-DATA … EXTERNAL-DATA>>`, osobno od instrukcji; wyjście przechodzi `policy.check_model_output`
  (pola `tool`, `action` i tym podobne = odrzucenie jako `injection_suspected`); proces modelu nie ma narzędzi.
- Model nie działa samodzielnie (ADR-15, migracja 014): poziom i górna granica autonomii wynoszą 0 w każdej kategorii, a próba ich podniesienia kończy się odpowiedzią 403 (`E_FORBIDDEN`). Każdy szkic odpowiedzi czeka na zatwierdzenie Danaco Official (`jobs.state = pending_approval`, `/api/queue/{id}/approve`), także w kategoriach klientów i spraw prawnych, finansów, zobowiązań, kodów i haseł, spamu oraz nadawcy nieznanego; samoczynnej wysyłki nie ma.
- Wiadomość z kodem jednorazowym nie ma zapisanej treści. Model nie może poluzować kategorii ścisłej z reguł.
- Przy wysyłce zasady są sprawdzane ponownie (blokada w międzyczasie, następnie szkic `blocked`, wpis audytu `blocked:policy`).

## Trasy (kontrakt `contracts/schemas/contract.json`)

`GET /api/mail` · `POST /api/mail/refresh` · `POST /api/mail/{id}/draft` · `GET /api/mail/drafts` · `GET /api/calendar` · `POST /api/calendar/refresh` ·
`POST /api/calendar/proposal` · `GET /api/context` · `POST /api/phone/events` (tylko urządzenie z Androidem). Błąd usługi zewnętrznej: `E_INTEGRATION_UNAVAILABLE` (503).
Powiadomienia (`notify.created`, rodzaje `mail`, `phone`, `job`) z procesów poza API przechodzą przez tabelę `outbox` (kanał `notify`) i relay sesji w rdzeniu.

## Migracje

`0010-mail` (`mail_messages`, `mail_drafts`), `0011-calendar-phone` (`calendar_events`, `phone_events`).

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
