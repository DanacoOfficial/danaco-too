// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Nagrywarka: zwalnianie mikrofonu przy anulowaniu w trakcie getUserMedia i przy błędzie MediaRecorder (atrapy API przeglądarki).
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Nagrywarka } from '../../src/lib/nagrywarka.ts';

class Sciezka {
  zatrzymana = false;
  stop(): void { this.zatrzymana = true; }
}
class Strumien {
  sciezki = [new Sciezka()];
  getTracks(): Sciezka[] { return this.sciezki; }
}

let rejestratory: AtrapaRejestratora[] = [];
let bladKonstruktora = false;
let bladStartu = false;

class AtrapaRejestratora {
  static isTypeSupported(mime: string): boolean { return mime === 'audio/webm;codecs=opus'; }
  state: 'inactive' | 'recording' = 'inactive';
  private sluchacze: Record<string, ((z: unknown) => void)[]> = {};
  constructor(_strumien: unknown, _opcje: unknown) {
    if (bladKonstruktora) throw new DOMException('Nieobsługiwane opcje', 'NotSupportedError');
    rejestratory.push(this);
  }
  addEventListener(nazwa: string, f: (z: unknown) => void): void { (this.sluchacze[nazwa] ??= []).push(f); }
  start(): void {
    if (bladStartu) throw new DOMException('Start nieudany', 'InvalidStateError');
    this.state = 'recording';
  }
  stop(): void {
    this.state = 'inactive';
    for (const f of this.sluchacze['dataavailable'] ?? []) f({ data: { size: 4 } });
    for (const f of this.sluchacze['stop'] ?? []) f({});
  }
}

const zapas: Record<string, PropertyDescriptor | undefined> = {};
function podmien(nazwa: string, wartosc: unknown): void {
  zapas[nazwa] = Object.getOwnPropertyDescriptor(globalThis, nazwa);
  Object.defineProperty(globalThis, nazwa, { value: wartosc, configurable: true, writable: true });
}

function atrapMikrofonu(getUserMedia: () => Promise<Strumien>): void {
  podmien('navigator', { mediaDevices: { getUserMedia } });
  podmien('MediaRecorder', AtrapaRejestratora);
}

beforeEach(() => {
  rejestratory = [];
  bladKonstruktora = false;
  bladStartu = false;
});
afterEach(() => {
  for (const [nazwa, opis] of Object.entries(zapas)) {
    if (opis) Object.defineProperty(globalThis, nazwa, opis);
    else delete (globalThis as Record<string, unknown>)[nazwa];
  }
});

test('anulowanie w trakcie getUserMedia zatrzymuje ścieżki strumienia i nie startuje nagrywania', async () => {
  const strumien = new Strumien();
  let dostarcz!: () => void;
  atrapMikrofonu(() => new Promise<Strumien>((ok) => { dostarcz = () => ok(strumien); }));
  const n = new Nagrywarka();
  const start = n.start(() => undefined);
  n.anuluj(); // użytkownik anuluje, zanim przeglądarka zakończy pytanie o zgodę
  dostarcz();
  await assert.rejects(start, (e: unknown) => e instanceof DOMException && e.name === 'AbortError');
  assert.equal(strumien.sciezki[0]!.zatrzymana, true, 'mikrofon nie może zostać włączony');
  assert.equal(rejestratory.length, 0);
  assert.equal(n.nagrywa, false);
});

test('zatrzymaj w trakcie getUserMedia też zwalnia strumień', async () => {
  const strumien = new Strumien();
  let dostarcz!: () => void;
  atrapMikrofonu(() => new Promise<Strumien>((ok) => { dostarcz = () => ok(strumien); }));
  const n = new Nagrywarka();
  const start = n.start(() => undefined);
  assert.equal(await n.zatrzymaj(), null);
  dostarcz();
  await assert.rejects(start);
  assert.equal(strumien.sciezki[0]!.zatrzymana, true);
});

test('błąd konstruktora MediaRecorder zwalnia strumień i jest rzucany dalej', async () => {
  const strumien = new Strumien();
  atrapMikrofonu(async () => strumien);
  bladKonstruktora = true;
  const n = new Nagrywarka();
  await assert.rejects(n.start(() => undefined), (e: unknown) => e instanceof DOMException && e.name === 'NotSupportedError');
  assert.equal(strumien.sciezki[0]!.zatrzymana, true);
  assert.equal(n.nagrywa, false);
});

test('błąd startu MediaRecorder zwalnia strumień', async () => {
  const strumien = new Strumien();
  atrapMikrofonu(async () => strumien);
  bladStartu = true;
  const n = new Nagrywarka();
  await assert.rejects(n.start(() => undefined), (e: unknown) => e instanceof DOMException && e.name === 'InvalidStateError');
  assert.equal(strumien.sciezki[0]!.zatrzymana, true);
});

test('poprawne nagranie: start, zatrzymanie zwraca dane i zwalnia mikrofon', async () => {
  const strumien = new Strumien();
  atrapMikrofonu(async () => strumien);
  const n = new Nagrywarka();
  await n.start(() => undefined);
  assert.equal(n.nagrywa, true);
  const nagranie = await n.zatrzymaj();
  assert.ok(nagranie && nagranie.size > 0);
  assert.equal(strumien.sciezki[0]!.zatrzymana, true);
});
