// Rozmowa głosowa w panelu (i w oknie odłączonym): mikrofon w dokumencie panelu (getUserMedia + MediaRecorder),
// koniec wypowiedzi wykrywany ciszą (VAD), rozpoznanie i synteza przez rdzeń — ten sam kanał co klient Android i kontrakt:
// POST /api/glos/rozpoznaj (voice.stt, ciało = nagranie Opus, podpis Ed25519 nad bajtami) i POST /api/glos/mow (voice.tts).
// Rozpoznany tekst idzie zwykłą drogą wiadomości (SterownikRozmowy.wyslij), a odpowiedź asystenta jest odczytywana na głos.
import { losowyNonce, sha256Hex, zBase64 } from '../../../web/src/core/kodowanie.ts';
import { podpisz, tekstZadania } from '../../../web/src/core/podpis.ts';
import { TEKST } from '../../../web/src/tekst/pl.ts';
import {
  bladMikrofonu, bladSerwera, DetektorCiszy, rms, sciezkaRozpoznania, tekstDoOdczytu, wybierzFormat, type Komunikat, type StanGlosu,
} from './glos-logika.ts';
import { BladRdzenia, type KlientRdzenia, type Tozsamosc } from './sesja.ts';
import { RDZEN } from './srodowisko.ts';

interface WynikRozpoznania { text: string; language?: string; segments?: number; confidence?: number }
interface WynikSyntezy { audio: string; mimeType: string; bytes: number }

const OCZEKIWANIE_NA_ODPOWIEDZ_MS = 120_000;
const TEKST_CISZY: Komunikat = TEKST.funkcjeUrzadzen.glos.cisza;

async function bladZOdpowiedzi(odp: Response): Promise<BladRdzenia> {
  let kod = `HTTP_${odp.status}`;
  let komunikat: string | undefined;
  try {
    const dane = (await odp.json()) as { code?: string; message?: string; payload?: { code?: string; message?: string } };
    const l = dane.payload ?? dane;
    if (l.code) kod = l.code;
    if (l.message) komunikat = l.message;
  } catch { /* ciało nie jest JSON */ }
  return new BladRdzenia(kod, komunikat, odp.status);
}

/** voice.stt: nagranie jako ciało binarne, podpis urządzenia nad skrótem SHA-256 bajtów (ADR-12). */
export async function rozpoznajMowe(t: Tozsamosc, nagranie: Blob, mime: string, rdzen: string = RDZEN): Promise<string> {
  const bajty = new Uint8Array(await nagranie.arrayBuffer());
  const cel = sciezkaRozpoznania(mime);
  const czas = Math.floor(Date.now() / 1000);
  const nonce = losowyNonce();
  const podpis = await podpisz(t.klucze.prywatny, tekstZadania('POST', cel, await sha256Hex(bajty), czas, nonce, t.deviceId!));
  let odp: Response;
  try {
    odp = await fetch(rdzen + cel, {
      method: 'POST',
      headers: {
        'Content-Type': mime.split(';')[0]!, 'X-Too-Device': t.deviceId!, 'X-Too-Timestamp': String(czas), 'X-Too-Nonce': nonce, 'X-Too-Signature': podpis,
      },
      body: bajty,
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new BladRdzenia('E_OFFLINE', undefined, 0);
  }
  if (!odp.ok) throw await bladZOdpowiedzi(odp);
  return ((await odp.json()) as WynikRozpoznania).text?.trim() ?? '';
}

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

export interface ZdarzeniaGlosu {
  stan: (s: StanGlosu) => void;
  blad: (k: Komunikat) => void;
  /** Wysyła rozpoznany tekst jak zwykłą wiadomość. */
  wyslij: (tekst: string) => Promise<boolean>;
  /** Panel boczny nie pokaże pytania o zgodę — karta z prośbą o zgodę. */
  otworzKarteZgody: () => void;
}

async function stanZgodyMikrofonu(): Promise<PermissionState | 'nieznany'> {
  try {
    return (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state;
  } catch {
    return 'nieznany'; // Firefox nie zna „microphone” w Permissions API
  }
}

export class SterownikGlosu {
  stan: StanGlosu = 'bezczynny';
  private nagrywarka: Nagrywarka | null = null;
  private odtwarzacz: HTMLAudioElement | null = null;
  private adresDzwieku: string | null = null;
  private zegarOczekiwania: ReturnType<typeof setTimeout> | null = null;
  private konczenie = false;

  constructor(
    private readonly klient: KlientRdzenia,
    private readonly tozsamosc: Tozsamosc,
    private readonly zdarzenia: ZdarzeniaGlosu,
  ) {}

  /** Stan czytany po await (mógł się zmienić: anulowanie, przerwanie). */
  private obecny(): StanGlosu {
    return this.stan;
  }

  private ustaw(s: StanGlosu): void {
    this.stan = s;
    this.zdarzenia.stan(s);
  }

  /** Przycisk mikrofonu: start → koniec wypowiedzi → (w trakcie rozpoznania i oczekiwania) anulowanie → przerwanie odczytu. */
  przelacz(): void {
    switch (this.stan) {
      case 'bezczynny': void this.start(); break;
      case 'sluchanie': void this.zakonczWypowiedz(); break;
      case 'odczyt': this.przerwijOdczyt(); break;
      default: this.anuluj(); break;
    }
  }

  async start(): Promise<void> {
    if (this.stan === 'odczyt') this.przerwijOdczyt();
    if (this.stan !== 'bezczynny') return;
    const n = new Nagrywarka();
    this.nagrywarka = n;
    this.konczenie = false;
    this.ustaw('sluchanie');
    try {
      await n.start((powod) => { void this.zakonczWypowiedz(powod); });
    } catch (e) {
      this.nagrywarka = null;
      this.ustaw('bezczynny');
      const nazwa = e instanceof DOMException ? e.name : e instanceof Error ? e.name : 'Error';
      const { komunikat, otworzKarteZgody } = bladMikrofonu(nazwa, await stanZgodyMikrofonu());
      this.zdarzenia.blad(komunikat);
      if (otworzKarteZgody) this.zdarzenia.otworzKarteZgody();
    }
  }

  async zakonczWypowiedz(powod: 'koniec' | 'cisza' = 'koniec'): Promise<void> {
    const n = this.nagrywarka;
    if (!n || this.stan !== 'sluchanie' || this.konczenie) return;
    this.konczenie = true;
    if (powod === 'cisza') {
      n.anuluj();
      this.nagrywarka = null;
      this.ustaw('bezczynny');
      this.zdarzenia.blad(TEKST_CISZY);
      return;
    }
    this.ustaw('rozpoznawanie');
    const nagranie = await n.zatrzymaj();
    this.nagrywarka = null;
    if (!nagranie) { this.ustaw('bezczynny'); this.zdarzenia.blad(TEKST_CISZY); return; }
    let tekst: string;
    try {
      tekst = await rozpoznajMowe(this.tozsamosc, nagranie, n.mime);
    } catch (e) {
      if (this.obecny() !== 'rozpoznawanie') return; // anulowano
      this.ustaw('bezczynny');
      this.zdarzenia.blad(e instanceof BladRdzenia ? bladSerwera(e.kod, e.offline, false) : bladSerwera('', false, false));
      return;
    }
    if (this.obecny() !== 'rozpoznawanie') return;
    if (!tekst) { this.ustaw('bezczynny'); this.zdarzenia.blad(TEKST_CISZY); return; }
    this.ustaw('oczekiwanie');
    const wyslano = await this.zdarzenia.wyslij(tekst);
    if (!wyslano) { this.ustaw('bezczynny'); return; }
    this.zegarOczekiwania = setTimeout(() => { if (this.stan === 'oczekiwanie') this.ustaw('bezczynny'); }, OCZEKIWANIE_NA_ODPOWIEDZ_MS);
  }

  /** Koniec odpowiedzi asystenta w rozmowie — odczyt na głos, jeśli pytanie zadano głosem. */
  async naOdpowiedz(tekst: string, zakonczona: boolean): Promise<void> {
    if (this.stan !== 'oczekiwanie') return;
    if (this.zegarOczekiwania) clearTimeout(this.zegarOczekiwania);
    const doOdczytu = tekstDoOdczytu(tekst);
    if (!zakonczona || !doOdczytu) { this.ustaw('bezczynny'); return; }
    this.ustaw('odczyt');
    try {
      const w = await this.klient.zadanie<WynikSyntezy>('POST', '/api/glos/mow', { text: doOdczytu });
      if (this.obecny() !== 'odczyt') return;
      this.adresDzwieku = URL.createObjectURL(new Blob([zBase64(w.audio) as BlobPart], { type: w.mimeType || 'audio/ogg' }));
      const a = new Audio(this.adresDzwieku);
      this.odtwarzacz = a;
      a.addEventListener('ended', () => this.koniecOdczytu(), { once: true });
      a.addEventListener('error', () => { this.koniecOdczytu(); this.zdarzenia.blad(bladSerwera('', false, true)); }, { once: true });
      await a.play();
    } catch (e) {
      if (this.obecny() !== 'odczyt') return;
      this.koniecOdczytu();
      this.zdarzenia.blad(e instanceof BladRdzenia ? bladSerwera(e.kod, e.offline, true) : bladSerwera('', false, true));
    }
  }

  przerwijOdczyt(): void {
    this.odtwarzacz?.pause();
    this.koniecOdczytu();
  }

  private koniecOdczytu(): void {
    this.odtwarzacz = null;
    if (this.adresDzwieku) URL.revokeObjectURL(this.adresDzwieku);
    this.adresDzwieku = null;
    if (this.stan === 'odczyt') this.ustaw('bezczynny');
  }

  anuluj(): void {
    if (this.zegarOczekiwania) clearTimeout(this.zegarOczekiwania);
    this.nagrywarka?.anuluj();
    this.nagrywarka = null;
    this.przerwijOdczyt();
    if (this.stan !== 'bezczynny') this.ustaw('bezczynny');
  }
}

