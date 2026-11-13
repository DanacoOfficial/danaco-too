# P01 — czas do pierwszego dźwięku odpowiedzi głosowej

Cel: p50 ≤ 1,5 s, p95 ≤ 2,5 s przy Wi-Fi; LTE p50 ≤ 2,0 s. Budżet etapów: VAD 300 ms + STT 250 + model 600 + TTS 250 + sieć 100 ms.

Metoda (telefon; potok bez urządzenia: nagranie z `tests/e2e/voice-fixture` podane rdzeniowi):

1. Klient zapisuje znaczniki `voice.eos` (koniec wypowiedzi) i `voice.first_audio` (pierwszy dźwięk) w dzienniku zdarzeń aplikacji (bez treści).
2. Rdzeń zapisuje czasy etapów w audycie technicznym: `stt_ms`, `model_ttfb_ms`, `tts_first_chunk_ms` (bez treści).
3. 30 powtórzeń; czas = `voice.first_audio − voice.eos`; zestawienie p50/p95 oraz podział na etapy.

