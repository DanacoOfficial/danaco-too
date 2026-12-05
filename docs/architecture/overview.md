<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/architecture/overview.md -->
<!-- Responsibility:   Documents overview.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0, 2026-12-05 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# Danaco Too — przegląd architektury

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
                   │ Caddy Nexusa: too.danaco-group.pl                    │
                   │ TLS; żądania podpisane (Uwierzytelnienie urządzeń)   │
                   └──────────────────────────────────────────────────────┘
                                               │  127.0.0.1:18481
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│ danaco-too: rdzeń (Python, ASGI; konto danaco-too-embedding-api)                           │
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
│ model (ADR-14)     │  │ agenci w tle       │  │ (kontrakt: część A)│  │ gniazdo panelu     │
└────────────────────┘  └────────────────────┘  └────────────────────┘  └────────────────────┘
Dane i usługi:
┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐
│ Stalwart           │  │ Nextcloud          │  │ model-accounts     │  │ PostgreSQL 18      │
│ JMAP, IMAP, SMTP   │  │ CalDAV             │  │ state.json (limity)│  │ + pgvector         │
│ adres: konfiguracja│  │ adres: konfiguracja│  │ odnowienia kont    │  │ gniazdo uniksowe   │
└────────────────────┘  └────────────────────┘  └────────────────────┘  └────────────────────┘
```

## Granice zaufania

| Strefa | Zawartość | Zasada |
|---|---|---|
| Urządzenia | klucz prywatny (sprzęt), pamięć podręczna zaszyfrowana kluczem urządzenia | brak kluczy API, brak haseł skrzynek; utrata = odwołanie klucza |
| Internet → Caddy | tylko `/v1/*` (podpisane żądania), `/pair` (kod jednorazowy), `/releases/*` (pliki publiczne), `/api/health` | żadnego innego punktu bez podpisu urządzenia |
| Rdzeń | wykonanie narzędzi modelu, polityka pochodzenia tury, dziennik | model wykonuje wyłącznie polecenia właściciela (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”); bez polecenia nie podejmuje działań — treść osób trzecich jest tylko klasyfikowana/streszczana |
| Pętla zwrotna serwera | brama `127.0.0.1:18480`, JMAP i CalDAV pod adresami z konfiguracji integracji (`services/core/src/danaco_too/integrations/settings.py`), gniazdo panelu | klucze i hasła w `/etc/danaco/secrets/danaco-too/`, nigdy w odpowiedziach do klientów |

Decyzje architektoniczne: [`../adr/`](../adr/). Procedury: [`../runbooks/`](../runbooks/).

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
