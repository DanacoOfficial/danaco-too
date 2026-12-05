// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/voice-logic.ts
// Responsibility:   Implements voice-logic.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Logika rozmowy głosowej bez zależności od przeglądarki (testy jednostkowe): wykrywanie końca wypowiedzi (VAD po energii),
// wybór formatu nagrania i kodeka rdzenia, komunikaty błędów mikrofonu, przycięcie odpowiedzi do odczytu.
// Kanał jak w kliencie Android i kontrakcie: voice.stt (POST /api/voice/recognize) i voice.tts (POST /api/voice/synthesize).
import { TEXT } from '../../../web/src/text/pl.ts';

export type VoiceState = 'idle' | 'listening' | 'recognition' | 'waiting' | 'readout';

export interface Message {
  title: string;
  description: string;
}

export type FrameResult = 'next' | 'end' | 'silence';

/**
 * Detektor ciszy po energii (RMS próbek −1…1), jak `EnergyVad` w Androidzie: wypowiedź kończy [ciszaMs] ciszy po mowie,
 * twardy limit [maksMs]; brak mowy przez [withoutSpeechMs] od startu daje „cisza” (nic nie zostanie wysłane).
 */
export class SilenceDetector {
  private heardSpeech = false;
  private silenceSince = -1;
  private start = -1;

  private readonly prog: number;
  private readonly silenceMs: number;
  private readonly maxMs: number;
  private readonly withoutSpeechMs: number;

  constructor(prog = 0.02, silenceMs = 1_200, maxMs = 20_000, withoutSpeechMs = 8_000) {
    this.prog = prog;
    this.silenceMs = silenceMs;
    this.maxMs = maxMs;
    this.withoutSpeechMs = withoutSpeechMs;
  }

  get speech(): boolean {
    return this.heardSpeech;
  }

  frame(rms: number, nowMs: number): FrameResult {
    if (this.start < 0) this.start = nowMs;
    if (rms >= this.prog) {
      this.heardSpeech = true;
      this.silenceSince = -1;
    } else if (this.silenceSince < 0) {
      this.silenceSince = nowMs;
    }
    if (nowMs - this.start >= this.maxMs) return this.heardSpeech ? 'end' : 'silence';
    if (!this.heardSpeech) return nowMs - this.start >= this.withoutSpeechMs ? 'silence' : 'next';
    return this.silenceSince >= 0 && nowMs - this.silenceSince >= this.silenceMs ? 'end' : 'next';
  }
}

/** Funkcja liczy średnią kwadratową próbek (Float32 z AnalyserNode). */
export function rms(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / samples.length);
}

export const RECORDING_FORMATS = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'] as const;

/** Funkcja zwraca pierwszy format obsługiwany przez MediaRecorder (Chromium: WebM/Opus, Firefox: Ogg/Opus). */
export function chooseFormat(handles: (mime: string) => boolean): string | null {
  return RECORDING_FORMATS.find((f) => handles(f)) ?? null;
}

/** Kodek i częstotliwość dla `POST /api/voice/recognize` (Opus koduje zawsze w 48 kHz). */
export function coreCodec(mime: string): { codec: 'WEBM_OPUS' | 'OGG_OPUS'; frequency: number } {
  return { codec: mime.startsWith('audio/ogg') ? 'OGG_OPUS' : 'WEBM_OPUS', frequency: 48_000 };
}

export function recognitionPath(mime: string): string {
  const { codec, frequency } = coreCodec(mime);
  return `/api/voice/recognize?codec=${codec}&frequency=${frequency}`;
}

const G = TEXT.deviceFeatures.voice;

/**
 * Funkcja zamienia błąd getUserMedia na komunikat. `consentState` z navigator.permissions ('prompt' w panelu bocznym Chromium oznacza,
 * że okna zgody nie da się tam pokazać — panel otwiera wtedy kartę z prośbą o zgodę).
 */
export function microphoneError(errorName: string, consentState: PermissionState | 'unknown'): { message: Message; openConsentTab: boolean } {
  switch (errorName) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return consentState === 'denied'
        ? { message: G.noConsent, openConsentTab: false }
        : { message: G.consentTab, openConsentTab: true };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return { message: G.noMicrophone, openConsentTab: false };
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return { message: G.microphoneBusy, openConsentTab: false };
    default:
      return { message: G.noSupport, openConsentTab: false };
  }
}

/** Funkcja zamienia błąd rdzenia przy rozpoznaniu lub syntezie na komunikat. */
export function serverError(code: string, offline: boolean, onReadout: boolean): Message {
  if (offline) return G.noConnection;
  if (code === 'E_VOICE_UNAVAILABLE') return G.voiceDisabled;
  return onReadout ? G.readError : G.recognitionError;
}

/** Funkcja przygotowuje odpowiedź do odczytu: bez bloków kodu i znaczników, przyciętą na granicy zdania (limit syntezy rdzenia 4800 bajtów). */
export function textToRead(text: string, limitChars = 1_500): string {
  const clean = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/[*_#>|]+/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= limitChars) return clean;
  const cut = clean.slice(0, limitChars);
  const sentenceEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return sentenceEnd > limitChars / 2 ? cut.slice(0, sentenceEnd + 1) : `${cut.trimEnd()}…`;
}

/** Funkcja zwraca etykietę stanu pod przyciskiem mikrofonu. */
export function stateDescription(state: VoiceState): string {
  switch (state) {
    case 'listening': return G.listening;
    case 'recognition': return G.recognition;
    case 'waiting': return G.waiting;
    case 'readout': return G.readout;
    default: return '';
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
