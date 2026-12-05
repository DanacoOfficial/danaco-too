<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- https://github.com/DanacoOfficial | support@danaco-group.pl -->
<!-- -->
<!-- Module:           docs/architecture/signature-vectors.md -->
<!-- Responsibility:   Documents signature-vectors.md. -->
<!-- Dependencies:     none -->
<!-- Author:           Danaco Official -->
<!-- Version:          1.0.0 -->
<!-- License:          see the LICENSE file or https://www.danaco-group.pl -->
# contracts/fixtures

Wspólne przykłady JSON kontraktu (koperty, zdarzenia), odczytywane i zapisywane przez Kotlin, Rust, TypeScript i rdzeń; zgodność języków porównywana po kanonizacji (`ladder full`).

## signatures.json — wspólne wektory podpisów (decyzja „Uwierzytelnienie urządzeń”)

Jedno źródło oczekiwanych wartości dla wszystkich implementacji podpisów. Liczono je funkcjami rdzenia (`services/core/src/danaco_too/auth.py`); kontrolują je:

| Test | Język |
|---|---|
| `services/core/tests/test_signature_vectors.py` | Python (rdzeń) |
| `apps/web/tests/vectors.test.ts` | TypeScript (klient webowy, WebCrypto) |
| Rust (`apps/windows/src-tauri/src/signature.rs`), Kotlin (`apps/android`) | poza zakresem na dziś — kolejne klienty dołączają ten sam plik |

Sekcje pliku:

- `tasks` — tekst podpisywanego żądania `DANACO-TOO-V1` (7 wierszy: prefiks, metoda wielkimi literami, cel z zapytaniem, SHA-256 ciała w hex, czas, nonce, `deviceId`; przy rejestracji `deviceId` = `register`).
- `wyzwania` — wyzwanie WebSocket `DANACO-TOO-WS-V1` (prefiks, nonce, `deviceId`).
- `rotacje` — rotacja klucza `DANACO-TOO-KEY-V1` (prefiks, `deviceId`, nowy klucz publiczny w Base64). Interfejs klienta jej nie podpisuje, ale rdzeń ją weryfikuje.
- `confirmations` — potwierdzenie działania krytycznego `DANACO-TOO-CONFIRM-V1` (prefiks, `deviceId`, działanie, SHA-256 kanonicznego ciała bez pola `confirmation`, czas): wejście, następnie `canonicalJson`, następnie `hashBody`, następnie `text`.
- `podpisy` — prawdziwe podpisy Ed25519 nad powyższymi tekstami (klucz publiczny i podpis w Base64); weryfikacja musi się powieść, a po zmianie choćby jednego znaku tekstu — nie. Klucz testowy pochodzi z ziarna SHA-256 napisu zapisanego w pliku i służy wyłącznie testom. Wpisy z polem `source` wyemitował prawdziwy kod rozszerzenia przeglądarki (wektor crosscheck przeniesiony ze starszego, usuniętego duplikatu rozszerzenia).

### Reguła kanonizacji ciała potwierdzenia

Skrót ciała to SHA-256 (hex) kanonicznego JSON-u ciała żądania **bez pola `confirmation`**. Kanon musi być identyczny bajt w bajt w każdym języku:

1. Klucze obiektów posortowane rosnąco (Python: `sort_keys=True`; porównanie punktów kodowych), na każdym poziomie zagnieżdżenia. Kolejność elementów tablic bez zmian.
2. Bez białych znaków: separatory `,` i `:` (Python: `separators=(",", ":")`).
3. UTF-8 bez ucieczki znaków spoza ASCII (Python: `ensure_ascii=False`); ucieczki tylko tam, gdzie wymaga ich JSON (`"`, `\`, znaki sterujące, na przykład `\n`).
4. Pola o wartości niezdefiniowanej (TypeScript: `undefined`) są pomijane; `null` zostaje jako `null`.
5. **Zakaz liczb niecałkowitych i zapisanych wykładniczo w polu `secret`** (i w ogóle w ciele potwierdzanym): `1.0`, `0.5`, `1e3` serializują się różnie w Pythonie, JavaScripcie, Rust i Kotlinie, więc skrót by się rozjechał. Wartości takie przekazuje się jako napis albo liczba całkowita (na przykład `"0.5"`, `500`).

Zmiana reguły albo prefiksu wymaga nowej wersji tekstu (`…-V2`), decyzji „Uwierzytelnienie urządzeń” i regeneracji wektorów funkcjami rdzenia.

<!-- Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved. -->
<!-- Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl -->
<!-- Support: support@danaco-group.pl -->
