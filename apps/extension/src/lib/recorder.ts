// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/recorder.ts
// Responsibility:   Implements recorder.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Nagrywanie wypowiedzi z mikrofonu (getUserMedia + MediaRecorder Opus) z wykrywaniem końca wypowiedzi (VAD po energii).
// Wspólne dla panelu rozszerzenia i pomocnika aplikacji Windows (WebView2) — bez zależności od API rozszerzenia.
import { SilenceDetector, rms, chooseFormat } from './voice-logic.ts';

/** Klasa nagrywa z mikrofonu i wykrywa koniec wypowiedzi. */
export class Recorder {
  private stream: MediaStream | null = null;
  private recorderInstance: MediaRecorder | null = null;
  private context: AudioContext | null = null;
  private clock: ReturnType<typeof setInterval> | null = null;
  private chunks: Blob[] = [];
  private cancelled = false;
  private generation = 0;
  mime = '';

  /** Otwiera mikrofon i zaczyna nagrywać; `onEnd` dostaje „koniec” (cisza po mowie) albo „cisza” (brak mowy). */
  async start(onEnd: (reason: 'end' | 'silence') => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new DOMException('Brak MediaRecorder', 'NotSupportedError');
    }
    const mime = chooseFormat((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) throw new DOMException('Brak formatu Opus', 'NotSupportedError');
    this.cancelled = false;
    const generation = ++this.generation;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    // Anulowanie (lub nowy start) w trakcie prośby o zgodę: strumień nie może zostać z włączonym mikrofonem.
    if (this.cancelled || generation !== this.generation) {
      stream.getTracks().forEach((s) => s.stop());
      throw new DOMException('Nagrywanie anulowane', 'AbortError');
    }
    this.stream = stream;
    try {
      this.mime = mime;
      this.chunks = [];
      this.recorderInstance = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32_000 });
      this.recorderInstance.addEventListener('dataavailable', (z) => { if (z.data.size > 0) this.chunks.push(z.data); });
      this.recorderInstance.start(250);

      // Detektor VAD mierzy energię sygnału co 50 ms. Gdy kontekst audio nie wystartuje (zasady autoodtwarzania), zostaje limit czasu i przycisk.
      const detector = new SilenceDetector();
      try {
        const context = new AudioContext();
        this.context = context;
        if (context.state !== 'running') await context.resume().catch(() => undefined);
        if (this.cancelled || generation !== this.generation) throw new DOMException('Nagrywanie anulowane', 'AbortError');
        const analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        context.createMediaStreamSource(stream).connect(analyser);
        const buffer = new Float32Array(analyser.fftSize);
        const active = context.state === 'running';
        const start = performance.now();
        this.clock = setInterval(() => {
          const now = performance.now();
          if (!active) { if (now - start > 15_000) onEnd('end'); return; }
          analyser.getFloatTimeDomainData(buffer);
          const result = detector.frame(rms(buffer), now);
          if (result !== 'next') onEnd(result);
        }, 50);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') throw e;
        this.clock = setTimeout(() => onEnd('end'), 15_000) as unknown as ReturnType<typeof setInterval>;
      }
    } catch (e) {
      this.release();
      throw e;
    }
  }

  get recording(): boolean {
    return this.recorderInstance?.state === 'recording';
  }

  /** Kończy nagrywanie i zwraca nagranie (null, gdy puste). */
  async stop(): Promise<Blob | null> {
    this.cancelled = true;
    const r = this.recorderInstance;
    if (!r || r.state === 'inactive') { this.release(); return null; }
    const end = new Promise<void>((ok) => r.addEventListener('stop', () => ok(), { once: true }));
    r.stop();
    await end;
    const recording = this.chunks.length ? new Blob(this.chunks, { type: this.mime }) : null;
    this.release();
    return recording && recording.size > 0 ? recording : null;
  }

  cancel(): void {
    this.cancelled = true;
    try { if (this.recorderInstance?.state === 'recording') this.recorderInstance.stop(); } catch { /* Nagrywarka jest już zatrzymana. */ }
    this.release();
  }

  private release(): void {
    if (this.clock) { clearInterval(this.clock); this.clock = null; }
    this.stream?.getTracks().forEach((s) => s.stop());
    this.stream = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
    this.recorderInstance = null;
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
