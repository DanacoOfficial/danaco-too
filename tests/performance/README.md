# tests/performance

Pomiary wydajności i rozmiaru (PC3 §T3.1): 15 metryk z celami w `cele.json`.

| Plik | Metryki | Uruchomienie |
|---|---|---|
| `pomiar_rdzenia.py` | kolejka offline (część rdzenia), pamięć rdzenia (obciążenie 20 klientów WS), TTFB API, połączenie WS i narzut strumienia modelu | `tools/klaster-testowy.sh python tests/performance/pomiar_rdzenia.py` (zależności: `requirements.txt`) |
| `budzety_rozmiaru.sh` | rozmiar APK, rozmiar instalatora NSIS, rozmiar ZIP rozszerzenia | `tests/performance/budzety_rozmiaru.sh [katalog]` |
| `urzadzenia/` | pozostałe metryki urządzeniowe (czas do pierwszego dźwięku, start aplikacji Android i Windows, wstrzyknięcie nakładki, bateria, jakość rozpoznawania słowa aktywującego): skrypty/instrukcje na emulator, telefon i maszynę `windows` (szkielety po fazach „klient Android”, „klient Windows” i „rozszerzenie przeglądarki”) | zob. nagłówki plików |

Pomiar rdzenia idzie na prawdziwym procesie uvicorn bez Caddy (127.0.0.1) — to dolne ograniczenie opóźnień; pomiar za Caddy na serwerze w fazie „testy bezpieczeństwa, wydajności i E2E” (T3.1).
Źródłem zdarzeń obciążenia jest `POST /api/kolejka` (każde = `queue.changed` do wszystkich klientów WS).
Wynik: `wydajnosc-rdzenia.json` + tabela „zmierzone vs cel”; kod wyjścia ≠ 0 przy niespełnionym celu (`--tylko-raport` wyłącza).
