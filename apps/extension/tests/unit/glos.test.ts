import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEKST } from '../../../web/src/tekst/pl.ts';
import {
  bladMikrofonu, bladSerwera, DetektorCiszy, kodekRdzenia, opisStanu, rms, sciezkaRozpoznania, tekstDoOdczytu, wybierzFormat,
} from '../../src/lib/glos-logika.ts';
import { sygnalAktualny } from '../../src/lib/sygnaly.ts';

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

// --- SterownikGlosu: błąd startu nagrywarki zwalnia mikrofon (CLI-06) ---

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
  const { SterownikGlosu } = await import('../../src/lib/glos.ts');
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
  const { SterownikGlosu } = await import('../../src/lib/glos.ts');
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
