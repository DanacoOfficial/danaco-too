// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/recorder.test.ts
// Responsibility:   Implements recorder.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Nagrywarka: zwalnianie mikrofonu przy anulowaniu w trakcie getUserMedia i przy błędzie MediaRecorder (atrapy API przeglądarki).
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Recorder } from '../../src/lib/recorder.ts';

class Path {
  stopped = false;
  stop(): void { this.stopped = true; }
}
class Stream {
  paths = [new Path()];
  getTracks(): Path[] { return this.paths; }
}

let recorders: RecorderStub[] = [];
let constructorError = false;
let startError = false;

class RecorderStub {
  static isTypeSupported(mime: string): boolean { return mime === 'audio/webm;codecs=opus'; }
  state: 'inactive' | 'recording' = 'inactive';
  private listeners: Record<string, ((z: unknown) => void)[]> = {};
  constructor(_stream: unknown, _options: unknown) {
    if (constructorError) throw new DOMException('Nieobsługiwane opcje', 'NotSupportedError');
    recorders.push(this);
  }
  addEventListener(name: string, f: (z: unknown) => void): void { (this.listeners[name] ??= []).push(f); }
  start(): void {
    if (startError) throw new DOMException('Start nieudany', 'InvalidStateError');
    this.state = 'recording';
  }
  stop(): void {
    this.state = 'inactive';
    for (const f of this.listeners['dataavailable'] ?? []) f({ data: { size: 4 } });
    for (const f of this.listeners['stop'] ?? []) f({});
  }
}

const margin: Record<string, PropertyDescriptor | undefined> = {};
function replace(name: string, value: unknown): void {
  margin[name] = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value: value, configurable: true, writable: true });
}

function microphoneStub(getUserMedia: () => Promise<Stream>): void {
  replace('navigator', { mediaDevices: { getUserMedia } });
  replace('MediaRecorder', RecorderStub);
}

beforeEach(() => {
  recorders = [];
  constructorError = false;
  startError = false;
});
afterEach(() => {
  for (const [name, description] of Object.entries(margin)) {
    if (description) Object.defineProperty(globalThis, name, description);
    else delete (globalThis as Record<string, unknown>)[name];
  }
});

test('anulowanie w trakcie getUserMedia zatrzymuje ścieżki strumienia i nie startuje nagrywania', async () => {
  const stream = new Stream();
  let deliver!: () => void;
  microphoneStub(() => new Promise<Stream>((ok) => { deliver = () => ok(stream); }));
  const n = new Recorder();
  const start = n.start(() => undefined);
  n.cancel(); // użytkownik anuluje, zanim przeglądarka zakończy pytanie o zgodę
  deliver();
  await assert.rejects(start, (e: unknown) => e instanceof DOMException && e.name === 'AbortError');
  assert.equal(stream.paths[0]!.stopped, true, 'mikrofon nie może zostać włączony');
  assert.equal(recorders.length, 0);
  assert.equal(n.recording, false);
});

test('zatrzymaj w trakcie getUserMedia też zwalnia strumień', async () => {
  const stream = new Stream();
  let deliver!: () => void;
  microphoneStub(() => new Promise<Stream>((ok) => { deliver = () => ok(stream); }));
  const n = new Recorder();
  const start = n.start(() => undefined);
  assert.equal(await n.stop(), null);
  deliver();
  await assert.rejects(start);
  assert.equal(stream.paths[0]!.stopped, true);
});

test('błąd konstruktora MediaRecorder zwalnia strumień i jest rzucany dalej', async () => {
  const stream = new Stream();
  microphoneStub(async () => stream);
  constructorError = true;
  const n = new Recorder();
  await assert.rejects(n.start(() => undefined), (e: unknown) => e instanceof DOMException && e.name === 'NotSupportedError');
  assert.equal(stream.paths[0]!.stopped, true);
  assert.equal(n.recording, false);
});

test('błąd startu MediaRecorder zwalnia strumień', async () => {
  const stream = new Stream();
  microphoneStub(async () => stream);
  startError = true;
  const n = new Recorder();
  await assert.rejects(n.start(() => undefined), (e: unknown) => e instanceof DOMException && e.name === 'InvalidStateError');
  assert.equal(stream.paths[0]!.stopped, true);
});

test('poprawne nagranie: start, zatrzymanie zwraca dane i zwalnia mikrofon', async () => {
  const stream = new Stream();
  microphoneStub(async () => stream);
  const n = new Recorder();
  await n.start(() => undefined);
  assert.equal(n.recording, true);
  const recording = await n.stop();
  assert.ok(recording && recording.size > 0);
  assert.equal(stream.paths[0]!.stopped, true);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
