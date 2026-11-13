# tests/performance

Pomiary wydajności i rozmiaru: 15 metryk z celami w `cele.json`.

| Plik | Metryki | Uruchomienie |
|---|---|---|
| `pomiar_rdzenia.py` | P09 (kolejka offline, część rdzenia), P13 (pamięć rdzenia, obciążenie 20 klientów WS), P14 (TTFB API, połączenie WS, narzut strumienia modelu) | `tools/klaster-testowy.sh python tests/performance/pomiar_rdzenia.py` (zależności: `requirements.txt`) |
| `budzety_rozmiaru.sh` | P10 APK, P11 NSIS, P12 ZIP rozszerzenia | `tests/performance/budzety_rozmiaru.sh [katalog]` |
| `urzadzenia/` | P01–P08, P15: skrypty/instrukcje na emulator, telefon i maszynę `windows` (wymagają zainstalowanego klienta) | zob. nagłówki plików |

Pomiar rdzenia idzie na prawdziwym procesie uvicorn bez Caddy (127.0.0.1) — to dolne ograniczenie opóźnień; pomiar za Caddy wymaga osobnego uruchomienia na serwerze.
Źródłem zdarzeń obciążenia jest `POST /api/kolejka` (każde = `queue.changed` do wszystkich klientów WS).
Wynik: `wydajnosc-rdzenia.json` + tabela „zmierzone vs cel”; kod wyjścia ≠ 0 przy niespełnionym celu (`--tylko-raport` wyłącza).
