// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Testy powłoki AplikacjaToo: zakładanie rozmowy (brak podwójnych rozmów), wyścig i buforowanie otworzRozmowe, ponawianie stanu.
// Fałszywy klient i magazyn (bez DOM): sprawdzamy czystą logikę stanu rozmowy i serializacji żądań.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Envelope, MessageInfo } from '@danaco-too/contract';
import { AplikacjaToo } from '../src/ui/app.ts';
import type { KlientRdzenia } from '../src/core/klient.ts';
import type { Magazyn } from '../src/core/magazyn.ts';

function odroczone<T>(): { p: Promise<T>; rozwiaz: (v: T) => void } {
  let rozwiaz!: (v: T) => void;
  const p = new Promise<T>((r) => { rozwiaz = r; });
  return { p, rozwiaz };
}

const magazynAtrapa = (): Magazyn => ({
  wczytaj: async () => null,
  zapisz: async () => undefined,
  usun: async () => undefined,
} as unknown as Magazyn);

function wiadomosc(messageId: string, role: 'user' | 'assistant', text: string, seq: number): MessageInfo {
  return { messageId, seq, role, text, status: role === 'user' ? 'sent' : 'complete', createdAt: '2026-10-20T10:00:00Z' } as MessageInfo;
}

function kopertaFragmentu(conversationId: string, index: number, text: string): Envelope {
  return { type: 'chat.chunk', id: 'e', sessionId: 's', payload: { conversationId, index, text }, status: 'ok', timestamp: '2026-10-20T10:00:01Z' } as unknown as Envelope;
}

test('wyslijWiadomosc: dwie szybkie wiadomości nowej rozmowy zakładają tylko jedną rozmowę', async () => {
  let zalozen = 0;
  const wyslane: string[] = [];
  const klient = {
    zalozRozmowe: async () => { zalozen += 1; await Promise.resolve(); return { conversationId: 'r1' }; },
    wyslij: async (_id: string, tekst: string) => { wyslane.push(tekst); return { conversationId: 'r1', messageId: 'm', duplicate: false }; },
    rozmowy: async () => ({ items: [] }),
  } as unknown as KlientRdzenia;
  const app = new AplikacjaToo(klient, magazynAtrapa());

  await Promise.all([app.wyslijWiadomosc('pierwsza'), app.wyslijWiadomosc('druga')]);

  assert.equal(zalozen, 1, 'zalozRozmowe wywołane dokładnie raz');
  assert.equal(app.rozmowa.rozmowaId, 'r1');
  assert.equal(app.rozmowa.dymki.length, 2);
  assert.deepEqual(wyslane.sort(), ['druga', 'pierwsza']);
});

test('otworzRozmowe: nowsze otwarcie wygrywa — starsze nie nadpisuje stanu (wyścig, licznik generacji)', async () => {
  const dA = odroczone<{ items: MessageInfo[]; hasMore: boolean }>();
  const klient = {
    historiaPelna: async (id: string) => (id === 'A' ? dA.p : { items: [wiadomosc('m1', 'user', 'B-pytanie', 1)], hasMore: false }),
    rozmowy: async () => ({ items: [] }),
  } as unknown as KlientRdzenia;
  const app = new AplikacjaToo(klient, magazynAtrapa());

  const pA = app.otworzRozmowe('A'); // generacja 1 — czeka
  const pB = app.otworzRozmowe('B'); // generacja 2 — kończy od razu
  await pB;
  assert.equal(app.rozmowa.rozmowaId, 'B');

  dA.rozwiaz({ items: [wiadomosc('m0', 'user', 'A-pytanie', 1)], hasMore: false });
  await pA; // starsze otwarcie: generacja nieaktualna → bez nadpisania
  assert.equal(app.rozmowa.rozmowaId, 'B', 'starsze otworzRozmowe nie nadpisało nowszego');
});

test('otworzRozmowe: fragment z koperty w trakcie pobierania historii zostaje nałożony po zHistorii', async () => {
  const klient = {
    historiaPelna: async (id: string) => {
      // Fragment strumienia dociera, zanim historia zostanie zbudowana — buforujemy go i nakładamy po odbudowie.
      (app as unknown as { obsluz(k: Envelope): void }).obsluz(kopertaFragmentu(id, 0, 'strumień-tekst'));
      return { items: [wiadomosc('m1', 'user', 'pytanie', 1)], hasMore: false };
    },
    rozmowy: async () => ({ items: [] }),
  } as unknown as KlientRdzenia;
  const app = new AplikacjaToo(klient, magazynAtrapa());

  await app.otworzRozmowe('r1');

  const odpowiedz = app.rozmowa.dymki.find((d) => d.rola === 'assistant');
  assert.ok(odpowiedz, 'fragment strumienia nie przepadł');
  assert.equal(odpowiedz.tekst, 'strumień-tekst');
  assert.equal(odpowiedz.stan, 'strumien');
});

test('odswiezStan: wywołanie w trakcie trwającego żądania nie przepada — jest powtarzane (flaga ponów)', async () => {
  let wywolan = 0;
  const bramka = odroczone<void>();
  const klient = {
    stan: async () => {
      wywolan += 1;
      if (wywolan === 1) await bramka.p; // pierwsze żądanie trzymamy, drugie wywołanie w tym czasie ma być zapamiętane
      return { pendingDecisions: 0 };
    },
    decyzje: async () => ({ items: [] }),
    rozmowy: async () => ({ items: [] }),
  } as unknown as KlientRdzenia;
  const app = new AplikacjaToo(klient, magazynAtrapa());
  app.tozsamosc = { deviceId: 'd', klucze: {} } as never;

  const pierwsze = app.odswiezStan();
  const drugie = app.odswiezStan(); // w trakcie pierwszego → ustawia „ponów”
  bramka.rozwiaz();
  await Promise.all([pierwsze, drugie]);
  // Mikrozadanie na powtórzenie z finally
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(wywolan, 2, 'zgubione odświeżenie zostało powtórzone');
});
