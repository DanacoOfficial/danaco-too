<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           services/worker/README.md -->
<!-- Responsibility:   Documents README.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# services/worker

Worker (`danaco-too-worker`, moduł `danaco_too_worker`): kolejka w PostgreSQL (`SKIP LOCKED`, decyzja „Kolejka zadań: PostgreSQL `SKIP LOCKED`”), planista integracji,
retencja treści osób trzecich. Kolejka i klasa `Worker` są w rdzeniu (`danaco_too.queue`, `danaco_too.worker`); ten pakiet
składa demona: obsługi domyślne (`retention.run`) + obsługi integracji (`danaco_too.integrations.handlers`) + planista.

## Kontrakt jednostki systemd

| Element | Wartość |
|---|---|
| `ExecStart` | `<venv>/bin/python -m danaco_too_worker` (to samo co `danaco-too-worker`) |
| `EnvironmentFile` | `environment.env` (`DANACO_TOO_PG_*`, `DANACO_TOO_*`) oraz `mail.env` (hasła aplikacji skrzynek JMAP) — wartości sekretów tylko tam |
| Zatrzymanie | `SIGTERM`/`SIGINT`, następnie worker nie pobiera nowych zadań i czeka na bieżące najwyżej 30 s; niedokończone zadanie jest przerywane i zwalniane przez `fail` (ponowienie, `last_error='interrupted'`), planista jest anulowany od razu, pula zamykana, kod wyjścia `0` |
| `TimeoutStopSec` | ≥ 40 s (30 s czekania na zadanie + zamknięcie puli); jednostki są w `danaco-config`, poza tym repozytorium |
| Kody wyjścia | `0` zatrzymanie łagodne · `1` brak konfiguracji bazy albo awaria zadania roboczego (worker/planista zakończył się sam, na przykład po utracie połączenia z bazą) · inne = awaria (`Restart=on-failure`) |
| Dziennik | JSON na stdout (`danaco_too.log`), bez treści wiadomości i bez sekretów |
| `Restart` | `on-failure`, `RestartSec=5` |

## Jeden proces workera

Produkcyjnie działa dokładnie jeden proces `danaco_too_worker` (obsługi domyślne + integracje + planista). `python -m danaco_too.worker`
rejestruje tylko `retention.run` i `memory.review` i służy do diagnostyki. Uruchomienie go równolegle z demonem powoduje, że oba procesy
pobierają te same rodzaje zadań (rodzaje się nakładają), a obsługi integracji istnieją tylko w demonie — nie łączyć ich na jednym serwerze.

## Awarie i dzierżawa zadań

- Jeśli worker albo planista zakończy się przed sygnałem zatrzymania (na przykład `PostgresConnectionError` w `claim`), demon zatrzymuje drugie zadanie,
  loguje klasę błędu (bez treści) i kończy proces kodem `1`; systemd (`Restart=on-failure`) uruchamia go ponownie.
- Zadanie `running` ma dzierżawę (`locked_by`, `locked_at`). Worker odświeża `locked_at` co 60 s; `reclaim_stale` odbiera zadania bez odświeżenia
  przez 600 s. `complete` i `fail` sprawdzają własność dzierżawy i numer próby, więc spóźniony worker nie nadpisze zadania przejętego przez inny.
- `mail.send` jest odporne na ponowienie: szkic dostaje `sending_started_at` i własny `Message-ID`; po błędzie (na przykład timeout) ponowienie najpierw
  szuka w JMAP wiadomości o tym `Message-ID` i oznacza szkic `sent` bez ponownej wysyłki. Błąd w ostatniej próbie oznacza szkic `failed`.
- `mail.sync` pomija wiadomości starsze niż `retention_third_party_content_days`, a `integrations.cleanup` nie kasuje wiadomości z otwartym szkicem
  (`pending_approval`, `scheduled`).
- Planista przy starcie i raz na dobę wywołuje `schedule_review`, więc urwany łańcuch `memory.review` odtwarza się sam.

## Rodzaje zadań

| Rodzaj | Skutek |
|---|---|
| `retention.run` | retencja rdzenia (rozmowy, transkrypcje, pamięć krótkoterminowa, zadania) |
| `mail.sync` | pobranie skrzynek JMAP, klasyfikacja, powiadomienia (payload `mailbox` zawęża do jednej skrzynki) |
| `mail.send` | wysyłka odpowiedzi ze szkicu po ponownej kontroli zasad autonomii (payload `draftId`) |
| `calendar.sync` | mirror kalendarza CalDAV na 14 dni |
| `integrations.cleanup` | retencja wiadomości i zdarzeń telefonu (okres `retention_third_party_content_days`) |

Planista zakłada `mail.sync` (i `calendar.sync`, gdy ustawiono `DANACO_TOO_CALDAV_URL`) co `DANACO_TOO_INTEGRATIONS_SYNC_INTERVAL_S`
(domyślnie 300 s) oraz `integrations.cleanup` raz na dobę; klucz deduplikacji = rodzaj, więc czeka najwyżej jedno zadanie danego rodzaju.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
