# services/worker

Worker (`danaco-too-worker`, moduł `danaco_too_worker`): kolejka w PostgreSQL (`SKIP LOCKED`, ADR-8), planista integracji,
retencja treści osób trzecich. Kolejka i klasa `Worker` są w rdzeniu (`danaco_too.queue`, `danaco_too.worker`); ten pakiet
składa demona: obsługi domyślne (`retention.run`) + obsługi integracji (`danaco_too.integrations.handlers`) + planista.

## Kontrakt jednostki systemd

| Element | Wartość |
|---|---|
| `ExecStart` | `<venv>/bin/python -m danaco_too_worker` (to samo co `danaco-too-worker`) |
| `EnvironmentFile` | `environment.env` (`DANACO_TOO_PG_*`, `DANACO_TOO_*`) oraz `mail.env` (hasła aplikacji skrzynek JMAP) — wartości sekretów tylko tam |
| Zatrzymanie | `SIGTERM`/`SIGINT` → pętle są anulowane, pula zamykana, kod wyjścia `0`; zadanie w toku trafia po `reclaim_stale` z powrotem do kolejki |
| Kody wyjścia | `0` zatrzymanie łagodne · `1` brak konfiguracji bazy · inne = awaria (`Restart=on-failure`) |
| Dziennik | JSON na stdout (`danaco_too.dziennik`), bez treści wiadomości i bez sekretów |
| `Restart` | `on-failure`, `RestartSec=5` |

## Rodzaje zadań

| Rodzaj | Skutek |
|---|---|
| `retention.run` | retencja rdzenia (rozmowy, transkrypcje, pamięć krótkoterminowa, zadania) |
| `mail.sync` | pobranie skrzynek JMAP, klasyfikacja, powiadomienia (payload `mailbox` zawęża do jednej skrzynki) |
| `mail.send` | wysyłka odpowiedzi ze szkicu po ponownej kontroli zasad autonomii (payload `draftId`) |
| `calendar.sync` | lustro kalendarza CalDAV na 14 dni |
| `integrations.cleanup` | retencja wiadomości i zdarzeń telefonu (okres `retention_third_party_content_days`) |

Planista zakłada `mail.sync` (i `calendar.sync`, gdy ustawiono `DANACO_TOO_CALDAV_URL`) co `DANACO_TOO_INTEGRATIONS_SYNC_INTERVAL_S`
(domyślnie 300 s) oraz `integrations.cleanup` raz na dobę; klucz deduplikacji = rodzaj, więc czeka najwyżej jedno zadanie danego rodzaju.
