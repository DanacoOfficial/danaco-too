// Nagrywanie wypowiedzi z mikrofonu (getUserMedia + MediaRecorder Opus) z wykrywaniem końca wypowiedzi (VAD po energii).
// Wspólne dla panelu rozszerzenia i pomocnika aplikacji Windows (WebView2) — bez zależności od API rozszerzenia.
import { DetektorCiszy, rms, wybierzFormat } from './glos-logika.ts';

/** Nagrywanie z mikrofonu z wykrywaniem końca wypowiedzi. */
export class Nagrywarka {
  private strumien: MediaStream | null = null;
  private rejestrator: MediaRecorder | null = null;
  private kontekst: AudioContext | null = null;
  private zegar: ReturnType<typeof setInterval> | null = null;
  private kawalki: Blob[] = [];
  mime = '';

  /** Otwiera mikrofon i zaczyna nagrywać; `naKoniec` dostaje „koniec” (cisza po mowie) albo „cisza” (brak mowy). */
  async start(naKoniec: (powod: 'koniec' | 'cisza') => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new DOMException('Brak MediaRecorder', 'NotSupportedError');
    }
    const mime = wybierzFormat((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) throw new DOMException('Brak formatu Opus', 'NotSupportedError');
    this.strumien = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.mime = mime;
    this.kawalki = [];
    this.rejestrator = new MediaRecorder(this.strumien, { mimeType: mime, audioBitsPerSecond: 32_000 });
    this.rejestrator.addEventListener('dataavailable', (z) => { if (z.data.size > 0) this.kawalki.push(z.data); });
    this.rejestrator.start(250);

    // VAD: energia sygnału co 50 ms. Gdy kontekst audio nie wystartuje (zasady autoodtwarzania), zostaje limit czasu i przycisk.
    const detektor = new DetektorCiszy();
    try {
      this.kontekst = new AudioContext();
      if (this.kontekst.state !== 'running') await this.kontekst.resume().catch(() => undefined);
      const analizator = this.kontekst.createAnalyser();
      analizator.fftSize = 2048;
      this.kontekst.createMediaStreamSource(this.strumien).connect(analizator);
      const bufor = new Float32Array(analizator.fftSize);
      const aktywny = this.kontekst.state === 'running';
      const start = performance.now();
      this.zegar = setInterval(() => {
        const teraz = performance.now();
        if (!aktywny) { if (teraz - start > 15_000) naKoniec('koniec'); return; }
        analizator.getFloatTimeDomainData(bufor);
        const wynik = detektor.ramka(rms(bufor), teraz);
        if (wynik !== 'dalej') naKoniec(wynik);
      }, 50);
    } catch {
      this.zegar = setTimeout(() => naKoniec('koniec'), 15_000) as unknown as ReturnType<typeof setInterval>;
    }
  }

  get nagrywa(): boolean {
    return this.rejestrator?.state === 'recording';
  }

  /** Kończy nagrywanie i zwraca nagranie (null, gdy puste). */
  async zatrzymaj(): Promise<Blob | null> {
    const r = this.rejestrator;
    if (!r || r.state === 'inactive') { this.zwolnij(); return null; }
    const koniec = new Promise<void>((ok) => r.addEventListener('stop', () => ok(), { once: true }));
    r.stop();
    await koniec;
    const nagranie = this.kawalki.length ? new Blob(this.kawalki, { type: this.mime }) : null;
    this.zwolnij();
    return nagranie && nagranie.size > 0 ? nagranie : null;
  }

  anuluj(): void {
    try { if (this.rejestrator?.state === 'recording') this.rejestrator.stop(); } catch { /* już zatrzymany */ }
    this.zwolnij();
  }

  private zwolnij(): void {
    if (this.zegar) { clearInterval(this.zegar); this.zegar = null; }
    this.strumien?.getTracks().forEach((s) => s.stop());
    this.strumien = null;
    void this.kontekst?.close().catch(() => undefined);
    this.kontekst = null;
    this.rejestrator = null;
  }
}

