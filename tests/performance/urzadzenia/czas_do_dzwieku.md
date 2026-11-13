# Czas do pierwszego dźwięku odpowiedzi głosowej

Cel (PC3 §T3.1): p50 ≤ 1,5 s, p95 ≤ 2,5 s przy Wi-Fi; LTE p50 ≤ 2,0 s [DO DECYZJI]. Budżet etapów: VAD 300 ms + STT 250 + model 600 + TTS 250 + sieć 100 ms.

Metoda (telefon; potok bez urządzenia: nagranie z `tests/e2e/voice-fixture` podane rdzeniowi):

1. Klient zapisuje znaczniki `voice.eos` (koniec wypowiedzi) i `voice.first_audio` (pierwszy dźwięk) w dzienniku zdarzeń aplikacji (bez treści).
2. Rdzeń zapisuje czasy etapów w audycie technicznym: `stt_ms`, `model_ttfb_ms`, `tts_first_chunk_ms` (bez treści).
3. 30 powtórzeń; czas = `voice.first_audio − voice.eos`; zestawienie p50/p95 oraz podział na etapy.
4. Wynik do `docs/acceptance/wyniki-<data>.md` (scenariusz odbioru „rozmowa głosowa: czas do dźwięku i przerwanie”).

Stan: potok głosowy powstaje w fazie „klient Android” (klient) i fazie „moduły rdzenia: model, głos, pamięć i agenci” (moduły); rdzeń z fazy „rdzeń” nie ma jeszcze tras głosowych — pomiar do włączenia po scaleniu tych faz.
