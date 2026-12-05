// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/voice.test.ts
// Responsibility:   Implements voice.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXT } from '../../../web/src/text/pl.ts';
import { generatePair } from '../../../web/src/core/signature.ts';
import { resetOffset } from '../../../web/src/core/time.ts';
import { CoreError } from '../../../web/src/core/client.ts';
import {
  microphoneError, serverError, SilenceDetector, coreCodec, stateDescription, rms, recognitionPath, textToRead, chooseFormat,
} from '../../src/lib/voice-logic.ts';
import { recognizeSpeech } from '../../src/lib/voice.ts';
import { currentSignal } from '../../src/lib/signals.ts';

const G = TEXT.deviceFeatures.voice;

test('VAD: koniec po 1,2 s ciszy następującej po mowie', () => {
  const d = new SilenceDetector();
  assert.equal(d.frame(0.001, 0), 'next');
  assert.equal(d.frame(0.2, 300), 'next');
  assert.equal(d.frame(0.15, 900), 'next');
  assert.equal(d.frame(0.001, 1000), 'next');
  assert.equal(d.frame(0.001, 2100), 'next');
  assert.equal(d.frame(0.001, 2200), 'end');
  assert.equal(d.speech, true);
});

test('VAD: mowa przerywa odliczanie ciszy', () => {
  const d = new SilenceDetector();
  d.frame(0.3, 0);
  d.frame(0.0, 100);
  assert.equal(d.frame(0.3, 1000), 'next');
  assert.equal(d.frame(0.0, 1100), 'next');
  assert.equal(d.frame(0.0, 2250), 'next');
  assert.equal(d.frame(0.0, 2300), 'end');
});

test('VAD: brak mowy przez 8 s daje „cisza”, twardy limit 20 s kończy wypowiedź', () => {
  const silently = new SilenceDetector();
  assert.equal(silently.frame(0.001, 0), 'next');
  assert.equal(silently.frame(0.001, 7999), 'next');
  assert.equal(silently.frame(0.001, 8000), 'silence');
  const long = new SilenceDetector();
  for (let t = 0; t < 20_000; t += 50) assert.equal(long.frame(0.3, t), 'next');
  assert.equal(long.frame(0.3, 20_000), 'end');
});

test('RMS próbek', () => {
  assert.equal(rms([]), 0);
  assert.equal(rms([0.5, -0.5, 0.5, -0.5]), 0.5);
  assert.ok(Math.abs(rms(Float32Array.from({ length: 480 }, (_, i) => Math.sin(i / 10))) - Math.SQRT1_2) < 0.02);
});

test('format nagrania i kodek rdzenia: WebM/Opus w Chromium, Ogg/Opus w Firefoksie', () => {
  assert.equal(chooseFormat((m) => m.startsWith('audio/webm')), 'audio/webm;codecs=opus');
  assert.equal(chooseFormat((m) => m.startsWith('audio/ogg')), 'audio/ogg;codecs=opus');
  assert.equal(chooseFormat(() => false), null);
  assert.deepEqual(coreCodec('audio/webm;codecs=opus'), { codec: 'WEBM_OPUS', frequency: 48_000 });
  assert.deepEqual(coreCodec('audio/ogg;codecs=opus'), { codec: 'OGG_OPUS', frequency: 48_000 });
  assert.equal(recognitionPath('audio/webm;codecs=opus'), '/api/voice/recognize?codec=WEBM_OPUS&frequency=48000');
});

test('błędy mikrofonu: odmowa, brak pytania w panelu, brak urządzenia, zajęty', () => {
  assert.deepEqual(microphoneError('NotAllowedError', 'denied'), { message: G.noConsent, openConsentTab: false });
  assert.deepEqual(microphoneError('NotAllowedError', 'prompt'), { message: G.consentTab, openConsentTab: true });
  assert.deepEqual(microphoneError('NotAllowedError', 'unknown'), { message: G.consentTab, openConsentTab: true });
  assert.equal(microphoneError('NotFoundError', 'granted').message, G.noMicrophone);
  assert.equal(microphoneError('NotReadableError', 'granted').message, G.microphoneBusy);
  assert.equal(microphoneError('NotSupportedError', 'granted').message, G.noSupport);
  for (const k of [G.noConsent, G.consentTab, G.noMicrophone, G.microphoneBusy, G.silence, G.recognitionError, G.voiceDisabled, G.readError, G.noConnection]) {
    assert.ok(k.title.endsWith('.') && k.description.endsWith('.'), k.title);
  }
});

test('błędy serwera głosu', () => {
  assert.equal(serverError('E_OFFLINE', true, false), G.noConnection);
  assert.equal(serverError('E_VOICE_UNAVAILABLE', false, true), G.voiceDisabled);
  assert.equal(serverError('E_INTERNAL', false, false), G.recognitionError);
  assert.equal(serverError('E_INTERNAL', false, true), G.readError);
});

test('tekst do odczytu: bez znaczników i kodu, przycięty na granicy zdania, mieści się w limicie syntezy', () => {
  assert.equal(textToRead('**Ważne:** zobacz [dokument](https://x.pl) i `kod`.\n\n```js\nx()\n```\nKoniec.'), 'Ważne: zobacz dokument i kod. Koniec.');
  const long = 'To jest zdanie numer jeden. '.repeat(100);
  const result = textToRead(long);
  assert.ok(result.length <= 1_500 && result.endsWith('.'));
  assert.ok(new TextEncoder().encode(textToRead('ąęółżźćń '.repeat(400))).length <= 4_800);
});

test('opisy stanów i sygnał skrótu', () => {
  assert.equal(stateDescription('listening'), G.listening);
  assert.equal(stateDescription('idle'), '');
  assert.equal(currentSignal(1_000, 10_000), true);
  assert.equal(currentSignal(1_000, 20_000), false);
  assert.equal(currentSignal('x', 1_000), false);
});

// Poniższe testy dotyczą tematu: SterownikGlosu: błąd startu nagrywarki zwalnia mikrofon (ustalenie „Mikrofon zostaje włączony po anulowaniu”).

function microphoneStub(getUserMedia: () => Promise<unknown>): () => void {
  const old = { nav: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), mr: Object.getOwnPropertyDescriptor(globalThis, 'MediaRecorder') };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia }, permissions: { query: async () => ({ state: 'granted' }) } }, configurable: true, writable: true });
  class MR {
    static isTypeSupported(): boolean { return true; }
    constructor() { throw new DOMException('Nieobsługiwane', 'NotSupportedError'); }
  }
  Object.defineProperty(globalThis, 'MediaRecorder', { value: MR, configurable: true, writable: true });
  return () => {
    if (old.nav) Object.defineProperty(globalThis, 'navigator', old.nav); else delete (globalThis as Record<string, unknown>)['navigator'];
    if (old.mr) Object.defineProperty(globalThis, 'MediaRecorder', old.mr); else delete (globalThis as Record<string, unknown>)['MediaRecorder'];
  };
}

test('SterownikGlosu.start: błąd po otwarciu strumienia wywołuje anuluj nagrywarki i zwalnia mikrofon', async () => {
  const { VoiceController } = await import('../../src/lib/voice.ts');
  const path = { stopped: false, stop() { this.stopped = true; } };
  const restore = microphoneStub(async () => ({ getTracks: () => [path] }));
  try {
    const errors: unknown[] = [];
    const states: string[] = [];
    const g = new VoiceController({} as never, {} as never, {
      state: (s) => states.push(s), error: (k) => errors.push(k), send: async () => true, openConsentTab: () => undefined,
    });
    await g.start();
    assert.equal(path.stopped, true, 'ścieżki strumienia zatrzymane');
    assert.equal(g.state, 'idle');
    assert.equal(errors.length, 1, 'użytkownik dostaje komunikat o błędzie');
  } finally {
    restore();
  }
});

test('SterownikGlosu: anulowanie w trakcie prośby o zgodę nie zgłasza błędu i zwalnia mikrofon', async () => {
  const { VoiceController } = await import('../../src/lib/voice.ts');
  const path = { stopped: false, stop() { this.stopped = true; } };
  let deliver!: () => void;
  const restore = microphoneStub(() => new Promise((ok) => { deliver = () => ok({ getTracks: () => [path] }); }));
  try {
    const errors: unknown[] = [];
    const g = new VoiceController({} as never, {} as never, {
      state: () => undefined, error: (k) => errors.push(k), send: async () => true, openConsentTab: () => undefined,
    });
    const start = g.start();
    g.cancel();
    deliver();
    await start;
    assert.equal(path.stopped, true);
    assert.equal(errors.length, 0, 'anulowanie przez użytkownika to nie błąd mikrofonu');
    assert.equal(g.state, 'idle');
  } finally {
    restore();
  }
});

// Poniższe testy dotyczą tematu: rozpoznajMowe: skorygowany zegar (czasRdzenia), ponowienie po 401, anulowanie wysyłki.

async function testIdentity(): Promise<{ keys: { privateKey: CryptoKey; publicKey: CryptoKey }; publicKey: string; deviceId: string; createdAt: string }> {
  const pair = await generatePair();
  return { keys: pair, publicKey: '', deviceId: 'dev-1', createdAt: 't' };
}

function answer(status: number, body: unknown, date?: string): Response {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (date) headers.set('date', date);
  return new Response(JSON.stringify(body), { status, headers: headers });
}

test('rozpoznajMowe: 401 z nagłówkiem Date koryguje zegar i ponawia raz z nowym znacznikiem', async () => {
  resetOffset();
  const t = await testIdentity();
  const markers: number[] = [];
  const oldFetch = globalThis.fetch;
  const coreDate = new Date(Date.now() + 3_600_000).toUTCString(); // Rdzeń wskazuje „godzinę do przodu”.
  let calls = 0;
  globalThis.fetch = (async (_url: string, options: RequestInit) => {
    calls += 1;
    markers.push(Number((options.headers as Record<string, string>)['X-Too-Timestamp']));
    return calls === 1 ? answer(401, { code: 'E_UNAUTHORIZED' }, coreDate) : answer(200, { text: '  cześć  ' }, coreDate);
  }) as typeof fetch;
  try {
    const text = await recognizeSpeech(t, new Blob([new Uint8Array([1, 2, 3])]), 'audio/webm;codecs=opus', 'https://too.danaco-group.pl');
    assert.equal(text, 'cześć');
    assert.equal(calls, 2, 'jedno ponowienie po 401');
    assert.ok(markers[1]! - markers[0]! >= 3_000, 'drugi znacznik uwzględnia korektę ~1 h z nagłówka Date');
  } finally {
    globalThis.fetch = oldFetch;
    resetOffset();
  }
});

test('rozpoznajMowe: 401 bez zmiany korekty nie ponawia (błąd zwracany)', async () => {
  resetOffset();
  const t = await testIdentity();
  const oldFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return answer(401, { code: 'E_UNAUTHORIZED' }); }) as typeof fetch; // Bez nagłówka Date korekta nie następuje.
  try {
    await assert.rejects(recognizeSpeech(t, new Blob([new Uint8Array([1])]), 'audio/webm;codecs=opus', 'https://too.danaco-group.pl'),
      (e: unknown) => e instanceof CoreError && e.status === 401);
    assert.equal(calls, 1, 'bez ponowienia, gdy zegar się nie zmienił');
  } finally {
    globalThis.fetch = oldFetch;
    resetOffset();
  }
});

test('rozpoznajMowe: anulowanie sygnałem przerywa wysyłkę (AbortError), nie udaje braku sieci', async () => {
  const t = await testIdentity();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = ((_url: string, options: RequestInit) => new Promise((_ok, reject) => {
    const s = options.signal!;
    if (s.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    s.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  })) as typeof fetch;
  try {
    const control = new AbortController();
    const promise = recognizeSpeech(t, new Blob([new Uint8Array([1])]), 'audio/webm;codecs=opus', 'https://too.danaco-group.pl', control.signal);
    control.abort();
    await assert.rejects(promise, (e: unknown) => e instanceof DOMException && e.name === 'AbortError');
  } finally {
    globalThis.fetch = oldFetch;
  }
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
