// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/voice.ts
// Responsibility:   Implements voice.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Rozmowa głosowa w panelu (i w oknie odłączonym): mikrofon w dokumencie panelu (getUserMedia + MediaRecorder),
// koniec wypowiedzi wykrywany ciszą (VAD), rozpoznanie i synteza przez rdzeń — ten sam kanał co klient Android i kontrakt:
// POST /api/voice/recognize (voice.stt, ciało = nagranie Opus, podpis Ed25519 nad bajtami) i POST /api/voice/synthesize (voice.tts).
// Rozpoznany tekst idzie zwykłą drogą wiadomości (SterownikRozmowy.wyslij), a odpowiedź asystenta jest odczytywana na głos.
import { randomNonce, sha256Hex, zBase64 } from '../../../web/src/core/encoding.ts';
import { coreTime, clockOffset, setFromHeaderDate } from '../../../web/src/core/time.ts';
import { sign, requestText } from '../../../web/src/core/signature.ts';
import { TEXT } from '../../../web/src/text/pl.ts';
import { microphoneError, serverError, recognitionPath, textToRead, type Message, type VoiceState } from './voice-logic.ts';
import { Recorder } from './recorder.ts';
import { CoreError, type CoreClient, type Identity } from './session.ts';
import { CORE } from './environment.ts';

interface RecognitionResult { text: string; language?: string; segments?: number; confidence?: number }
interface SynthesisResult { audio: string; mimeType: string; bytes: number }

const ANSWER_WAIT_MS = 120_000;
const RECORDING_UPLOAD_MS = 45_000;
/** Pomiar czasu odpowiedzi dłuższy niż to nie nadaje się do korekty zegara z nagłówka Date (jak w kliencie rdzenia). */
const MAX_RTT_CORRECTION_MS = 5_000;
const SILENCE_TEXT: Message = TEXT.deviceFeatures.voice.silence;

async function errorFromAnswer(reply: Response): Promise<CoreError> {
  let code = `HTTP_${reply.status}`;
  let message: string | undefined;
  try {
    const data = (await reply.json()) as { code?: string; message?: string; payload?: { code?: string; message?: string } };
    const l = data.payload ?? data;
    if (l.code) code = l.code;
    if (l.message) message = l.message;
  } catch { /* Ciało odpowiedzi nie jest JSON. */ }
  return new CoreError(code, message, reply.status);
}

/**
 * Funkcja wysyła nagranie (voice.stt) jako ciało binarne, a podpis urządzenia liczy nad skrótem SHA-256 bajtów (decyzja „Uwierzytelnienie urządzeń”). Znacznik czasu bierze
 * ze skorygowanego zegara rdzenia (czasRdzenia) — nie Date.now() — bo zegar urządzenia bywa przesunięty poza okno ±120 s.
 * Gdy mimo to rdzeń odrzuci podpis (401), a z nagłówka Date wynika nowa korekta, ponawia raz z poprawionym znacznikiem.
 * `signal` (opcjonalny) pozwala przerwać wysyłkę nagrania (anulowanie przez użytkownika).
 */
export async function recognizeSpeech(t: Identity, recording: Blob, mime: string, core: string = CORE, signal?: AbortSignal): Promise<string> {
  const bytes = new Uint8Array(await recording.arrayBuffer());
  const target = recognitionPath(mime);
  const hash = await sha256Hex(bytes);
  const execute = async (): Promise<Response> => {
    const time = coreTime();
    const nonce = randomNonce();
    const signature = await sign(t.keys.privateKey, requestText('POST', target, hash, time, nonce, t.deviceId!));
    const timeout = AbortSignal.timeout(RECORDING_UPLOAD_MS);
    const sent = Date.now();
    const reply = await fetch(core + target, {
      method: 'POST',
      headers: {
        'Content-Type': mime.split(';')[0]!, 'X-Too-Device': t.deviceId!, 'X-Too-Timestamp': String(time), 'X-Too-Nonce': nonce, 'X-Too-Signature': signature,
      },
      body: bytes,
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    const received = Date.now();
    // Korekta zegara z nagłówka Date (także przy 401): kolejny podpis dostaje poprawiony znacznik czasu.
    if (received - sent < MAX_RTT_CORRECTION_MS) {
      try { setFromHeaderDate(reply.headers?.get('date') ?? null, sent, received); } catch { /* Atrapy w testach nie mają nagłówków. */ }
    }
    return reply;
  };
  let reply: Response;
  try {
    const before = clockOffset();
    reply = await execute();
    if (reply.status === 401 && clockOffset() !== before) reply = await execute();
  } catch (e) {
    if (signal?.aborted) throw e; // Anulowano przez użytkownika — nie mylić z brakiem sieci.
    throw new CoreError('E_OFFLINE', undefined, 0);
  }
  if (!reply.ok) throw await errorFromAnswer(reply);
  return ((await reply.json()) as RecognitionResult).text?.trim() ?? '';
}

export interface VoiceEvents {
  state: (s: VoiceState) => void;
  error: (k: Message) => void;
  /** Wysyła rozpoznany tekst jak zwykłą wiadomość. */
  send: (text: string) => Promise<boolean>;
  /** Panel boczny nie pokaże pytania o zgodę — karta z prośbą o zgodę. */
  openConsentTab: () => void;
}

async function microphoneConsentState(): Promise<PermissionState | 'unknown'> {
  try {
    return (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state;
  } catch {
    return 'unknown'; // Firefox nie zna „microphone” w Permissions API.
  }
}

export class VoiceController {
  state: VoiceState = 'idle';
  private recorder: Recorder | null = null;
  private player: HTMLAudioElement | null = null;
  private audioAddress: string | null = null;
  private waitClock: ReturnType<typeof setTimeout> | null = null;
  private recognitionControl: AbortController | null = null;
  private finishing = false;

  private readonly client: CoreClient;
  private readonly identity: Identity;
  private readonly events: VoiceEvents;

  // Pola jawne (bez „parameter properties”): moduł działa też w testach `node --test` z samym usuwaniem typów.
  constructor(client: CoreClient, identity: Identity, events: VoiceEvents) {
    this.client = client;
    this.identity = identity;
    this.events = events;
  }

  /** Stan czytany po await (mógł się zmienić: anulowanie, przerwanie). */
  private current(): VoiceState {
    return this.state;
  }

  private set(s: VoiceState): void {
    this.state = s;
    this.events.state(s);
  }

  /** Przycisk mikrofonu przechodzi przez stany: start, koniec wypowiedzi, (w trakcie rozpoznania i oczekiwania) anulowanie i przerwanie odczytu. */
  toggle(): void {
    switch (this.state) {
      case 'idle': void this.start(); break;
      case 'listening': void this.finishUtterance(); break;
      case 'readout': this.interruptReadout(); break;
      default: this.cancel(); break;
    }
  }

  async start(): Promise<void> {
    if (this.state === 'readout') this.interruptReadout();
    if (this.state !== 'idle') return;
    const n = new Recorder();
    this.recorder = n;
    this.finishing = false;
    this.set('listening');
    try {
      await n.start((reason) => { void this.finishUtterance(reason); });
    } catch (e) {
      n.cancel(); // Zwolnienie mikrofonu także wtedy, gdy start zawiódł po otwarciu strumienia.
      // Anulowano w trakcie prośby o zgodę (lub zaczęła się nowsza wypowiedź): nie nadpisuj stanu ani nie zgłaszaj błędu.
      if (this.recorder !== n) return;
      this.recorder = null;
      this.set('idle');
      const name = e instanceof DOMException ? e.name : e instanceof Error ? e.name : 'Error';
      const { message, openConsentTab } = microphoneError(name, await microphoneConsentState());
      this.events.error(message);
      if (openConsentTab) this.events.openConsentTab();
    }
  }

  async finishUtterance(reason: 'end' | 'silence' = 'end'): Promise<void> {
    const n = this.recorder;
    if (!n || this.state !== 'listening' || this.finishing) return;
    this.finishing = true;
    if (reason === 'silence') {
      n.cancel();
      this.recorder = null;
      this.set('idle');
      this.events.error(SILENCE_TEXT);
      return;
    }
    this.set('recognition');
    const recording = await n.stop();
    this.recorder = null;
    if (!recording) { this.set('idle'); this.events.error(SILENCE_TEXT); return; }
    const control = new AbortController();
    this.recognitionControl = control;
    let text: string;
    try {
      text = await recognizeSpeech(this.identity, recording, n.mime, CORE, control.signal);
    } catch (e) {
      if (this.current() !== 'recognition' || control.signal.aborted) return; // Anulowano.
      this.set('idle');
      this.events.error(e instanceof CoreError ? serverError(e.code, e.offline, false) : serverError('', false, false));
      return;
    }
    if (this.current() !== 'recognition') return;
    if (!text) { this.set('idle'); this.events.error(SILENCE_TEXT); return; }
    this.set('waiting');
    const sent = await this.events.send(text);
    if (!sent) { this.set('idle'); return; }
    this.waitClock = setTimeout(() => { if (this.state === 'waiting') this.set('idle'); }, ANSWER_WAIT_MS);
  }

  /** Koniec odpowiedzi asystenta w rozmowie — odczyt na głos, jeśli pytanie zadano głosem. */
  async onAnswer(text: string, finished: boolean): Promise<void> {
    if (this.state !== 'waiting') return;
    if (this.waitClock) clearTimeout(this.waitClock);
    const toRead = textToRead(text);
    if (!finished || !toRead) { this.set('idle'); return; }
    this.set('readout');
    try {
      const w = await this.client.task<SynthesisResult>('POST', '/api/voice/synthesize', { text: toRead });
      if (this.current() !== 'readout') return;
      this.audioAddress = URL.createObjectURL(new Blob([zBase64(w.audio) as BlobPart], { type: w.mimeType || 'audio/ogg' }));
      const a = new Audio(this.audioAddress);
      this.player = a;
      a.addEventListener('ended', () => this.readoutEnd(), { once: true });
      a.addEventListener('error', () => { this.readoutEnd(); this.events.error(serverError('', false, true)); }, { once: true });
      await a.play();
    } catch (e) {
      if (this.current() !== 'readout') return;
      this.readoutEnd();
      this.events.error(e instanceof CoreError ? serverError(e.code, e.offline, true) : serverError('', false, true));
    }
  }

  interruptReadout(): void {
    this.player?.pause();
    this.readoutEnd();
  }

  private readoutEnd(): void {
    this.player = null;
    if (this.audioAddress) URL.revokeObjectURL(this.audioAddress);
    this.audioAddress = null;
    if (this.state === 'readout') this.set('idle');
  }

  cancel(): void {
    if (this.waitClock) clearTimeout(this.waitClock);
    this.recorder?.cancel();
    this.recorder = null;
    this.recognitionControl?.abort(); // Wywołanie przerywa trwającą wysyłkę nagrania (voice.stt).
    this.recognitionControl = null;
    this.interruptReadout();
    if (this.state !== 'idle') this.set('idle');
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
