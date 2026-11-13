# Danaco Too — przegląd architektury

Źródło: plan architektury `PC1-architektura.md` §C1 (plan, etap 2). Podpisano: Danaco Official.

## Składniki i połączenia

```
KLIENCI (klucz urządzenia: Keystore/StrongBox, TPM; rozszerzenie: klucz programowy)
┌────────────────────────────┐  ┌────────────────────────────┐  ┌────────────────────────────┐
│ Android (Kotlin, Compose)  │  │ Windows x64 (Tauri 2)      │  │ Rozszerzenie MV3           │
│ SMS, powiadomienia,        │  │ zasobnik, skrót, pomocnik  │  │ nakładka, panel boczny,    │
│ połączenia, nakładka, głos │  │ przy kursorze, przybornik  │  │ poczta w przeglądarce      │
│ bramka SMS                 │  │ krawędzi, autostart        │  │ (klucz programowy)         │
└────────────────────────────┘  └────────────────────────────┘  └────────────────────────────┘
               │                               │                               │
               └───────────────────────────────┬───────────────────────────────┘
                                               │  WSS sterowanie + WSS audio; rozszerzenie: HTTPS + SSE
                   ┌──────────────────────────────────────────────────────┐
                   │ Caddy: too.danaco-group.pl [DO DECYZJI]              │
                   │ TLS; żądania podpisane (Uwierzytelnienie urządzeń)   │
                   └──────────────────────────────────────────────────────┘
                                               │  127.0.0.1:18481
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│ danaco-too: rdzeń (Python, ASGI; konto danaco-too)                                         │
│ ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌────────────┐  │
│ │ gateway    │ │ policy     │ │ pipeline   │ │ voice      │ │ memory     │ │ audit      │  │
│ │ WS, HTTP,  │ │ poziomy,   │ │ treść      │ │ STT, TTS,  │ │ szukanie   │ │ dziennik,  │  │
│ │ sesje      │ │ autonomia  │ │ klasyfikuje│ │ strumień   │ │ semantyczne│ │ cofnięcie  │  │
│ └────────────┘ └────────────┘ └────────────┘ └────────────┘ └────────────┘ └────────────┘  │
│ adaptery: model | agents | decisions | orders | mail | calendar | usage                    │
│ worker (danaco-too-worker): kolejka PG, planista, zestawienie dzienne, retencja            │
└────────────────────────────────────────────────────────────────────────────────────────────┘
Mechanizmy Danaco (pętla zwrotna):
┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐
│ brama Code CLI     │  │ agenci_w_tle       │  │ eksport decyzji    │  │ panel diagnostic   │
│ 127.0.0.1:18480    │  │ import modułu      │  │ hook work-mode     │  │ Centrum zleceń API │
│ model (ścieżka)    │  │ agenci w tle       │  │ (kontrakt: część A)│  │ gniazdo panelu     │
└────────────────────┘  └────────────────────┘  └────────────────────┘  └────────────────────┘
Ścieżka do modelu (pole „model (ścieżka)”): decyzja „Ścieżka dostępu do modelu”.
Dane i usługi:
┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐
│ Stalwart           │  │ Nextcloud x2       │  │ model-accounts     │  │ PostgreSQL 18      │
│ JMAP 127.0.0.1:2580│  │ CalDAV             │  │ state.json (limity)│  │ + pgvector         │
│ IMAP, SMTP, CalDAV │  │ 127.0.0.1:8200/8201│  │ odnowienia kont    │  │ danaco-too-database│
└────────────────────┘  └────────────────────┘  └────────────────────┘  └────────────────────┘
```

## Granice zaufania

| Strefa | Zawartość | Zasada |
|---|---|---|
| Urządzenia | klucz prywatny (sprzęt), pamięć podręczna zaszyfrowana kluczem urządzenia | brak kluczy API, brak haseł skrzynek; utrata = odwołanie klucza |
| Internet → Caddy | tylko `/v1/*` (podpisane żądania), `/pair` (kod jednorazowy), `/releases/*` (pliki publiczne), `/api/zdrowie` | żadnego innego punktu bez podpisu urządzenia |
| Rdzeń | wykonanie narzędzi modelu, polityka pochodzenia tury, dziennik | model wykonuje wyłącznie polecenia właściciela (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”); bez polecenia nie podejmuje działań — treść osób trzecich jest tylko klasyfikowana/streszczana |
| Pętla zwrotna serwera | brama `:18480`, JMAP `:2580`, Nextcloud `:8200/:8201`, gniazdo panelu | klucze i hasła w `/etc/danaco/secrets/danaco-too/`, nigdy w odpowiedziach do klientów |

## Stan po fazie „szkielet repozytorium”

Zrealizowane: układ monorepo, kontrakt 0.1.0 z generatorami, szkielet rdzenia (`GET /api/zdrowie`), schemat bazy, generator tokenów, atrapy i drabina jakości. Pozostałe składniki (gateway WS, policy, pipeline, voice, memory, audit, adaptery, worker, klienci) powstają w fazach „rdzeń”, „klient Android”, „klient Windows”, „rozszerzenie przeglądarki” i „integracje i moduły rdzenia”.

Decyzje architektoniczne: [`../adr/`](../adr/). Procedury: [`../runbooks/`](../runbooks/).
