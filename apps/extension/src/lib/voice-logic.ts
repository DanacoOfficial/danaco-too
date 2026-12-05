// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Logika rozmowy głosowej bez zależności od przeglądarki (testy jednostkowe): wykrywanie końca wypowiedzi (VAD po energii),
// wybór formatu nagrania i kodeka rdzenia, komunikaty błędów mikrofonu, przycięcie odpowiedzi do odczytu.
// Kanał jak w kliencie Android i kontrakcie: voice.stt (POST /api/voice/recognize) i voice.tts (POST /api/voice/synthesize).
import { TEKST } from '../../../web/src/text/pl.ts';

export type StanGlosu = 'bezczynny' | 'sluchanie' | 'rozpoznawanie' | 'oczekiwanie' | 'odczyt';

export interface Komunikat {
  tytul: string;
  opis: string;
}

export type WynikRamki = 'dalej' | 'koniec' | 'cisza';

/**
 * Detektor ciszy po energii (RMS próbek −1…1), jak `EnergyVad` w Androidzie: wypowiedź kończy [ciszaMs] ciszy po mowie,
 * twardy limit [maksMs]; brak mowy przez [bezMowyMs] od startu daje „cisza” (nic nie zostanie wysłane).
 */
export class DetektorCiszy {
  private slyszanoMowe = false;
  private ciszaOd = -1;
  private start = -1;

  private readonly prog: number;
  private readonly ciszaMs: number;
  private readonly maksMs: number;
  private readonly bezMowyMs: number;

  constructor(prog = 0.02, ciszaMs = 1_200, maksMs = 20_000, bezMowyMs = 8_000) {
    this.prog = prog;
    this.ciszaMs = ciszaMs;
    this.maksMs = maksMs;
    this.bezMowyMs = bezMowyMs;
  }

  get mowa(): boolean {
    return this.slyszanoMowe;
  }

  ramka(rms: number, terazMs: number): WynikRamki {
    if (this.start < 0) this.start = terazMs;
    if (rms >= this.prog) {
      this.slyszanoMowe = true;
      this.ciszaOd = -1;
    } else if (this.ciszaOd < 0) {
      this.ciszaOd = terazMs;
    }
    if (terazMs - this.start >= this.maksMs) return this.slyszanoMowe ? 'koniec' : 'cisza';
    if (!this.slyszanoMowe) return terazMs - this.start >= this.bezMowyMs ? 'cisza' : 'dalej';
    return this.ciszaOd >= 0 && terazMs - this.ciszaOd >= this.ciszaMs ? 'koniec' : 'dalej';
  }
}

/** Średnia kwadratowa próbek (Float32 z AnalyserNode). */
export function rms(probki: ArrayLike<number>): number {
  if (probki.length === 0) return 0;
  let suma = 0;
  for (let i = 0; i < probki.length; i++) suma += probki[i]! * probki[i]!;
  return Math.sqrt(suma / probki.length);
}

export const FORMATY_NAGRANIA = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'] as const;

/** Pierwszy format obsługiwany przez MediaRecorder (Chromium: WebM/Opus, Firefox: Ogg/Opus). */
export function wybierzFormat(obsluguje: (mime: string) => boolean): string | null {
  return FORMATY_NAGRANIA.find((f) => obsluguje(f)) ?? null;
}

/** Kodek i częstotliwość dla `POST /api/voice/recognize` (Opus koduje zawsze w 48 kHz). */
export function kodekRdzenia(mime: string): { kodek: 'WEBM_OPUS' | 'OGG_OPUS'; czestotliwosc: number } {
  return { kodek: mime.startsWith('audio/ogg') ? 'OGG_OPUS' : 'WEBM_OPUS', czestotliwosc: 48_000 };
}

export function sciezkaRozpoznania(mime: string): string {
  const { kodek, czestotliwosc } = kodekRdzenia(mime);
  return `/api/voice/recognize?codec=${kodek}&frequency=${czestotliwosc}`;
}

const G = TEKST.funkcjeUrzadzen.glos;

/**
 * Błąd getUserMedia → komunikat. `stanZgody` z navigator.permissions ('prompt' w panelu bocznym Chromium oznacza,
 * że okna zgody nie da się tam pokazać — panel otwiera wtedy kartę z prośbą o zgodę).
 */
export function bladMikrofonu(nazwaBledu: string, stanZgody: PermissionState | 'nieznany'): { komunikat: Komunikat; otworzKarteZgody: boolean } {
  switch (nazwaBledu) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return stanZgody === 'denied'
        ? { komunikat: G.brakZgody, otworzKarteZgody: false }
        : { komunikat: G.zgodaKarta, otworzKarteZgody: true };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return { komunikat: G.brakMikrofonu, otworzKarteZgody: false };
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return { komunikat: G.mikrofonZajety, otworzKarteZgody: false };
    default:
      return { komunikat: G.brakObslugi, otworzKarteZgody: false };
  }
}

/** Błąd rdzenia przy rozpoznaniu lub syntezie → komunikat. */
export function bladSerwera(kod: string, offline: boolean, przyOdczycie: boolean): Komunikat {
  if (offline) return G.brakPolaczenia;
  if (kod === 'E_VOICE_UNAVAILABLE') return G.glosWylaczony;
  return przyOdczycie ? G.bladOdczytu : G.bladRozpoznania;
}

/** Odpowiedź do odczytu: bez bloków kodu i znaczników, przycięta na granicy zdania (limit syntezy rdzenia 4800 bajtów). */
export function tekstDoOdczytu(tekst: string, limitZnakow = 1_500): string {
  const czysty = tekst
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[*_#>|]+/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (czysty.length <= limitZnakow) return czysty;
  const ciecie = czysty.slice(0, limitZnakow);
  const koniecZdania = Math.max(ciecie.lastIndexOf('. '), ciecie.lastIndexOf('! '), ciecie.lastIndexOf('? '));
  return koniecZdania > limitZnakow / 2 ? ciecie.slice(0, koniecZdania + 1) : `${ciecie.trimEnd()}…`;
}

/** Etykieta stanu pod przyciskiem mikrofonu. */
export function opisStanu(stan: StanGlosu): string {
  switch (stan) {
    case 'sluchanie': return G.sluchanie;
    case 'rozpoznawanie': return G.rozpoznawanie;
    case 'oczekiwanie': return G.oczekiwanie;
    case 'odczyt': return G.odczyt;
    default: return '';
  }
}
