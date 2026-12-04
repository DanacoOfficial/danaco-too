// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEKST } from '../../../web/src/text/pl.ts';
import { generujPare } from '../../../web/src/core/signature.ts';
import { zerujPrzesuniecie } from '../../../web/src/core/time.ts';
import { BladRdzenia } from '../../../web/src/core/client.ts';
import {
  bladMikrofonu, bladSerwera, DetektorCiszy, kodekRdzenia, opisStanu, rms, sciezkaRozpoznania, tekstDoOdczytu, wybierzFormat,
} from '../../src/lib/voice-logic.ts';
import { rozpoznajMowe } from '../../src/lib/voice.ts';
import { sygnalAktualny } from '../../src/lib/signals.ts';

const G = TEKST.funkcjeUrzadzen.glos;

test('VAD: koniec po 1,2 s ciszy następującej po mowie', () => {
  const d = new DetektorCiszy();
  assert.equal(d.ramka(0.001, 0), 'dalej');
  assert.equal(d.ramka(0.2, 300), 'dalej');
  assert.equal(d.ramka(0.15, 900), 'dalej');
  assert.equal(d.ramka(0.001, 1000), 'dalej');
  assert.equal(d.ramka(0.001, 2100), 'dalej');
  assert.equal(d.ramka(0.001, 2200), 'koniec');
  assert.equal(d.mowa, true);
});

test('VAD: mowa przerywa odliczanie ciszy', () => {
  const d = new DetektorCiszy();
  d.ramka(0.3, 0);
  d.ramka(0.0, 100);
  assert.equal(d.ramka(0.3, 1000), 'dalej');
  assert.equal(d.ramka(0.0, 1100), 'dalej');
  assert.equal(d.ramka(0.0, 2250), 'dalej');
  assert.equal(d.ramka(0.0, 2300), 'koniec');
});

test('VAD: brak mowy przez 8 s daje „cisza”, twardy limit 20 s kończy wypowiedź', () => {
  const cicho = new DetektorCiszy();
  assert.equal(cicho.ramka(0.001, 0), 'dalej');
  assert.equal(cicho.ramka(0.001, 7999), 'dalej');
  assert.equal(cicho.ramka(0.001, 8000), 'cisza');
  const dlugo = new DetektorCiszy();
  for (let t = 0; t < 20_000; t += 50) assert.equal(dlugo.ramka(0.3, t), 'dalej');
  assert.equal(dlugo.ramka(0.3, 20_000), 'koniec');
});

test('RMS próbek', () => {
  assert.equal(rms([]), 0);
  assert.equal(rms([0.5, -0.5, 0.5, -0.5]), 0.5);
  assert.ok(Math.abs(rms(Float32Array.from({ length: 480 }, (_, i) => Math.sin(i / 10))) - Math.SQRT1_2) < 0.02);
});

test('format nagrania i kodek rdzenia: WebM/Opus w Chromium, Ogg/Opus w Firefoksie', () => {
  assert.equal(wybierzFormat((m) => m.startsWith('audio/webm')), 'audio/webm;codecs=opus');
  assert.equal(wybierzFormat((m) => m.startsWith('audio/ogg')), 'audio/ogg;codecs=opus');
  assert.equal(wybierzFormat(() => false), null);
  assert.deepEqual(kodekRdzenia('audio/webm;codecs=opus'), { kodek: 'WEBM_OPUS', czestotliwosc: 48_000 });
  assert.deepEqual(kodekRdzenia('audio/ogg;codecs=opus'), { kodek: 'OGG_OPUS', czestotliwosc: 48_000 });
  assert.equal(sciezkaRozpoznania('audio/webm;codecs=opus'), '/api/glos/rozpoznaj?kodek=WEBM_OPUS&czestotliwosc=48000');
});

test('błędy mikrofonu: odmowa, brak pytania w panelu, brak urządzenia, zajęty', () => {
  assert.deepEqual(bladMikrofonu('NotAllowedError', 'denied'), { komunikat: G.brakZgody, otworzKarteZgody: false });
  assert.deepEqual(bladMikrofonu('NotAllowedError', 'prompt'), { komunikat: G.zgodaKarta, otworzKarteZgody: true });
  assert.deepEqual(bladMikrofonu('NotAllowedError', 'nieznany'), { komunikat: G.zgodaKarta, otworzKarteZgody: true });
  assert.equal(bladMikrofonu('NotFoundError', 'granted').komunikat, G.brakMikrofonu);
  assert.equal(bladMikrofonu('NotReadableError', 'granted').komunikat, G.mikrofonZajety);
  assert.equal(bladMikrofonu('NotSupportedError', 'granted').komunikat, G.brakObslugi);
  for (const k of [G.brakZgody, G.zgodaKarta, G.brakMikrofonu, G.mikrofonZajety, G.cisza, G.bladRozpoznania, G.glosWylaczony, G.bladOdczytu, G.brakPolaczenia]) {
    assert.ok(k.tytul.endsWith('.') && k.opis.endsWith('.'), k.tytul);
  }
});

test('błędy serwera głosu', () => {
  assert.equal(bladSerwera('E_OFFLINE', true, false), G.brakPolaczenia);
  assert.equal(bladSerwera('E_VOICE_UNAVAILABLE', false, true), G.glosWylaczony);
  assert.equal(bladSerwera('E_INTERNAL', false, false), G.bladRozpoznania);
  assert.equal(bladSerwera('E_INTERNAL', false, true), G.bladOdczytu);
});

test('tekst do odczytu: bez znaczników i kodu, przycięty na granicy zdania, mieści się w limicie syntezy', () => {
  assert.equal(tekstDoOdczytu('**Ważne:** zobacz [dokument](https://x.pl) i `kod`.\n\n```js\nx()\n```\nKoniec.'), 'Ważne: zobacz dokument i kod. Koniec.');
  const dlugi = 'To jest zdanie numer jeden. '.repeat(100);
  const wynik = tekstDoOdczytu(dlugi);
  assert.ok(wynik.length <= 1_500 && wynik.endsWith('.'));
  assert.ok(new TextEncoder().encode(tekstDoOdczytu('ąęółżźćń '.repeat(400))).length <= 4_800);
});

test('opisy stanów i sygnał skrótu', () => {
  assert.equal(opisStanu('sluchanie'), G.sluchanie);
  assert.equal(opisStanu('bezczynny'), '');
  assert.equal(sygnalAktualny(1_000, 10_000), true);
  assert.equal(sygnalAktualny(1_000, 20_000), false);
  assert.equal(sygnalAktualny('x', 1_000), false);
});

// --- SterownikGlosu: błąd startu nagrywarki zwalnia mikrofon (ustalenie „Mikrofon zostaje włączony po anulowaniu”) ---

function atrapaMikrofonu(getUserMedia: () => Promise<unknown>): () => void {
  const stare = { nav: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), mr: Object.getOwnPropertyDescriptor(globalThis, 'MediaRecorder') };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia }, permissions: { query: async () => ({ state: 'granted' }) } }, configurable: true, writable: true });
  class MR {
    static isTypeSupported(): boolean { return true; }
    constructor() { throw new DOMException('Nieobsługiwane', 'NotSupportedError'); }
  }
  Object.defineProperty(globalThis, 'MediaRecorder', { value: MR, configurable: true, writable: true });
  return () => {
    if (stare.nav) Object.defineProperty(globalThis, 'navigator', stare.nav); else delete (globalThis as Record<string, unknown>)['navigator'];
    if (stare.mr) Object.defineProperty(globalThis, 'MediaRecorder', stare.mr); else delete (globalThis as Record<string, unknown>)['MediaRecorder'];
  };
}

test('SterownikGlosu.start: błąd po otwarciu strumienia wywołuje anuluj nagrywarki i zwalnia mikrofon', async () => {
  const { SterownikGlosu } = await import('../../src/lib/voice.ts');
  const sciezka = { zatrzymana: false, stop() { this.zatrzymana = true; } };
  const przywroc = atrapaMikrofonu(async () => ({ getTracks: () => [sciezka] }));
  try {
    const bledy: unknown[] = [];
    const stany: string[] = [];
    const g = new SterownikGlosu({} as never, {} as never, {
      stan: (s) => stany.push(s), blad: (k) => bledy.push(k), wyslij: async () => true, otworzKarteZgody: () => undefined,
    });
    await g.start();
    assert.equal(sciezka.zatrzymana, true, 'ścieżki strumienia zatrzymane');
    assert.equal(g.stan, 'bezczynny');
    assert.equal(bledy.length, 1, 'użytkownik dostaje komunikat o błędzie');
  } finally {
    przywroc();
  }
});

test('SterownikGlosu: anulowanie w trakcie prośby o zgodę nie zgłasza błędu i zwalnia mikrofon', async () => {
  const { SterownikGlosu } = await import('../../src/lib/voice.ts');
  const sciezka = { zatrzymana: false, stop() { this.zatrzymana = true; } };
  let dostarcz!: () => void;
  const przywroc = atrapaMikrofonu(() => new Promise((ok) => { dostarcz = () => ok({ getTracks: () => [sciezka] }); }));
  try {
    const bledy: unknown[] = [];
    const g = new SterownikGlosu({} as never, {} as never, {
      stan: () => undefined, blad: (k) => bledy.push(k), wyslij: async () => true, otworzKarteZgody: () => undefined,
    });
    const start = g.start();
    g.anuluj();
    dostarcz();
    await start;
    assert.equal(sciezka.zatrzymana, true);
    assert.equal(bledy.length, 0, 'anulowanie przez użytkownika to nie błąd mikrofonu');
    assert.equal(g.stan, 'bezczynny');
  } finally {
    przywroc();
  }
});

// --- rozpoznajMowe: skorygowany zegar (czasRdzenia), ponowienie po 401, anulowanie wysyłki ---

async function tozsamoscTestowa(): Promise<{ klucze: { prywatny: CryptoKey; publiczny: CryptoKey }; kluczPubliczny: string; deviceId: string; utworzono: string }> {
  const para = await generujPare();
  return { klucze: para, kluczPubliczny: '', deviceId: 'dev-1', utworzono: 't' };
}

function odpowiedz(status: number, cialo: unknown, date?: string): Response {
  const naglowki = new Headers({ 'Content-Type': 'application/json' });
  if (date) naglowki.set('date', date);
  return new Response(JSON.stringify(cialo), { status, headers: naglowki });
}

test('rozpoznajMowe: 401 z nagłówkiem Date koryguje zegar i ponawia raz z nowym znacznikiem', async () => {
  zerujPrzesuniecie();
  const t = await tozsamoscTestowa();
  const znaczniki: number[] = [];
  const stareFetch = globalThis.fetch;
  const dataRdzenia = new Date(Date.now() + 3_600_000).toUTCString(); // rdzeń „godzinę do przodu”
  let wywolan = 0;
  globalThis.fetch = (async (_url: string, opcje: RequestInit) => {
    wywolan += 1;
    znaczniki.push(Number((opcje.headers as Record<string, string>)['X-Too-Timestamp']));
    return wywolan === 1 ? odpowiedz(401, { code: 'E_UNAUTHORIZED' }, dataRdzenia) : odpowiedz(200, { text: '  cześć  ' }, dataRdzenia);
  }) as typeof fetch;
  try {
    const tekst = await rozpoznajMowe(t, new Blob([new Uint8Array([1, 2, 3])]), 'audio/webm;codecs=opus', 'https://too.danaco-group.pl');
    assert.equal(tekst, 'cześć');
    assert.equal(wywolan, 2, 'jedno ponowienie po 401');
    assert.ok(znaczniki[1]! - znaczniki[0]! >= 3_000, 'drugi znacznik uwzględnia korektę ~1 h z nagłówka Date');
  } finally {
    globalThis.fetch = stareFetch;
    zerujPrzesuniecie();
  }
});

test('rozpoznajMowe: 401 bez zmiany korekty nie ponawia (błąd zwracany)', async () => {
  zerujPrzesuniecie();
  const t = await tozsamoscTestowa();
  const stareFetch = globalThis.fetch;
  let wywolan = 0;
  globalThis.fetch = (async () => { wywolan += 1; return odpowiedz(401, { code: 'E_UNAUTHORIZED' }); }) as typeof fetch; // bez nagłówka Date → brak korekty
  try {
    await assert.rejects(rozpoznajMowe(t, new Blob([new Uint8Array([1])]), 'audio/webm;codecs=opus', 'https://too.danaco-group.pl'),
      (e: unknown) => e instanceof BladRdzenia && e.status === 401);
    assert.equal(wywolan, 1, 'bez ponowienia, gdy zegar się nie zmienił');
  } finally {
    globalThis.fetch = stareFetch;
    zerujPrzesuniecie();
  }
});

test('rozpoznajMowe: anulowanie sygnałem przerywa wysyłkę (AbortError), nie udaje braku sieci', async () => {
  const t = await tozsamoscTestowa();
  const stareFetch = globalThis.fetch;
  globalThis.fetch = ((_url: string, opcje: RequestInit) => new Promise((_ok, odrzuc) => {
    const s = opcje.signal!;
    if (s.aborted) { odrzuc(new DOMException('Aborted', 'AbortError')); return; }
    s.addEventListener('abort', () => odrzuc(new DOMException('Aborted', 'AbortError')), { once: true });
  })) as typeof fetch;
  try {
    const sterowanie = new AbortController();
    const obietnica = rozpoznajMowe(t, new Blob([new Uint8Array([1])]), 'audio/webm;codecs=opus', 'https://too.danaco-group.pl', sterowanie.signal);
    sterowanie.abort();
    await assert.rejects(obietnica, (e: unknown) => e instanceof DOMException && e.name === 'AbortError');
  } finally {
    globalThis.fetch = stareFetch;
  }
});
