// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Rozmowa głosowa w panelu (i w oknie odłączonym): mikrofon w dokumencie panelu (getUserMedia + MediaRecorder),
// koniec wypowiedzi wykrywany ciszą (VAD), rozpoznanie i synteza przez rdzeń — ten sam kanał co klient Android i kontrakt:
// POST /api/voice/recognize (voice.stt, ciało = nagranie Opus, podpis Ed25519 nad bajtami) i POST /api/voice/synthesize (voice.tts).
// Rozpoznany tekst idzie zwykłą drogą wiadomości (SterownikRozmowy.wyslij), a odpowiedź asystenta jest odczytywana na głos.
import { losowyNonce, sha256Hex, zBase64 } from '../../../web/src/core/encoding.ts';
import { czasRdzenia, przesuniecieZegara, ustawZNaglowkaDate } from '../../../web/src/core/time.ts';
import { podpisz, tekstZadania } from '../../../web/src/core/signature.ts';
import { TEKST } from '../../../web/src/text/pl.ts';
import { bladMikrofonu, bladSerwera, sciezkaRozpoznania, tekstDoOdczytu, type Komunikat, type StanGlosu } from './voice-logic.ts';
import { Nagrywarka } from './recorder.ts';
import { BladRdzenia, type KlientRdzenia, type Tozsamosc } from './session.ts';
import { RDZEN } from './environment.ts';

interface WynikRozpoznania { text: string; language?: string; segments?: number; confidence?: number }
interface WynikSyntezy { audio: string; mimeType: string; bytes: number }

const OCZEKIWANIE_NA_ODPOWIEDZ_MS = 120_000;
const WYSYLKA_NAGRANIA_MS = 45_000;
/** Pomiar czasu odpowiedzi dłuższy niż to nie nadaje się do korekty zegara z nagłówka Date (jak w kliencie rdzenia). */
const MAKS_RTT_KOREKTY_MS = 5_000;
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

/**
 * voice.stt: nagranie jako ciało binarne, podpis urządzenia nad skrótem SHA-256 bajtów (decyzja „Uwierzytelnienie urządzeń”). Znacznik czasu bierze
 * ze skorygowanego zegara rdzenia (czasRdzenia) — nie Date.now() — bo zegar urządzenia bywa przesunięty poza okno ±120 s.
 * Gdy mimo to rdzeń odrzuci podpis (401), a z nagłówka Date wynika nowa korekta, ponawia raz z poprawionym znacznikiem.
 * `sygnal` (opcjonalny) pozwala przerwać wysyłkę nagrania (anulowanie przez użytkownika).
 */
export async function rozpoznajMowe(t: Tozsamosc, nagranie: Blob, mime: string, rdzen: string = RDZEN, sygnal?: AbortSignal): Promise<string> {
  const bajty = new Uint8Array(await nagranie.arrayBuffer());
  const cel = sciezkaRozpoznania(mime);
  const skrot = await sha256Hex(bajty);
  const wykonaj = async (): Promise<Response> => {
    const czas = czasRdzenia();
    const nonce = losowyNonce();
    const podpis = await podpisz(t.klucze.prywatny, tekstZadania('POST', cel, skrot, czas, nonce, t.deviceId!));
    const timeout = AbortSignal.timeout(WYSYLKA_NAGRANIA_MS);
    const wyslano = Date.now();
    const odp = await fetch(rdzen + cel, {
      method: 'POST',
      headers: {
        'Content-Type': mime.split(';')[0]!, 'X-Too-Device': t.deviceId!, 'X-Too-Timestamp': String(czas), 'X-Too-Nonce': nonce, 'X-Too-Signature': podpis,
      },
      body: bajty,
      signal: sygnal ? AbortSignal.any([timeout, sygnal]) : timeout,
    });
    const odebrano = Date.now();
    // Korekta zegara z nagłówka Date (także przy 401): kolejny podpis dostaje poprawiony znacznik czasu.
    if (odebrano - wyslano < MAKS_RTT_KOREKTY_MS) {
      try { ustawZNaglowkaDate(odp.headers?.get('date') ?? null, wyslano, odebrano); } catch { /* atrapy bez nagłówków */ }
    }
    return odp;
  };
  let odp: Response;
  try {
    const przed = przesuniecieZegara();
    odp = await wykonaj();
    if (odp.status === 401 && przesuniecieZegara() !== przed) odp = await wykonaj();
  } catch (e) {
    if (sygnal?.aborted) throw e; // anulowano przez użytkownika — nie mylić z brakiem sieci
    throw new BladRdzenia('E_OFFLINE', undefined, 0);
  }
  if (!odp.ok) throw await bladZOdpowiedzi(odp);
  return ((await odp.json()) as WynikRozpoznania).text?.trim() ?? '';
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
  private sterowanieRozpoznania: AbortController | null = null;
  private konczenie = false;

  private readonly klient: KlientRdzenia;
  private readonly tozsamosc: Tozsamosc;
  private readonly zdarzenia: ZdarzeniaGlosu;

  // Pola jawne (bez „parameter properties”): moduł działa też w testach `node --test` z samym usuwaniem typów.
  constructor(klient: KlientRdzenia, tozsamosc: Tozsamosc, zdarzenia: ZdarzeniaGlosu) {
    this.klient = klient;
    this.tozsamosc = tozsamosc;
    this.zdarzenia = zdarzenia;
  }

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
      n.anuluj(); // zwolnienie mikrofonu także wtedy, gdy start zawiódł po otwarciu strumienia
      // Anulowano w trakcie prośby o zgodę (lub zaczęła się nowsza wypowiedź): nie nadpisuj stanu ani nie zgłaszaj błędu.
      if (this.nagrywarka !== n) return;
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
    const sterowanie = new AbortController();
    this.sterowanieRozpoznania = sterowanie;
    let tekst: string;
    try {
      tekst = await rozpoznajMowe(this.tozsamosc, nagranie, n.mime, RDZEN, sterowanie.signal);
    } catch (e) {
      if (this.obecny() !== 'rozpoznawanie' || sterowanie.signal.aborted) return; // anulowano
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
      const w = await this.klient.zadanie<WynikSyntezy>('POST', '/api/voice/synthesize', { text: doOdczytu });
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
    this.sterowanieRozpoznania?.abort(); // przerwij trwającą wysyłkę nagrania (voice.stt)
    this.sterowanieRozpoznania = null;
    this.przerwijOdczyt();
    if (this.stan !== 'bezczynny') this.ustaw('bezczynny');
  }
}

