// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/app.test.ts
// Responsibility:   Implements app.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Testy powłoki AplikacjaToo: zakładanie rozmowy (brak podwójnych rozmów), wyścig i buforowanie otworzRozmowe, ponawianie stanu.
// Fałszywy klient i magazyn (bez DOM): sprawdzamy czystą logikę stanu rozmowy i serializacji żądań.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Envelope, MessageInfo } from '@danaco-too/contract';
import { TooApp } from '../src/ui/app.ts';
import type { CoreClient } from '../src/core/client.ts';
import type { Store } from '../src/core/storage.ts';

function deferred<T>(): { p: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void;
  const p = new Promise<T>((r) => { resolve = r; });
  return { p, resolve };
}

const storeStub = (): Store => ({
  load: async () => null,
  save: async () => undefined,
  remove: async () => undefined,
} as unknown as Store);

function message(messageId: string, role: 'user' | 'assistant', text: string, seq: number): MessageInfo {
  return { messageId, seq, role, text, status: role === 'user' ? 'sent' : 'complete', createdAt: '2026-10-20T10:00:00Z' } as MessageInfo;
}

function fragmentEnvelope(conversationId: string, index: number, text: string): Envelope {
  return { type: 'chat.chunk', id: 'e', sessionId: 's', payload: { conversationId, index, text }, status: 'ok', timestamp: '2026-10-20T10:00:01Z' } as unknown as Envelope;
}

test('wyslijWiadomosc: dwie szybkie wiadomości nowej rozmowy zakładają tylko jedną rozmowę', async () => {
  let assumptions = 0;
  const sent: string[] = [];
  const client = {
    createConversation: async () => { assumptions += 1; await Promise.resolve(); return { conversationId: 'r1' }; },
    send: async (_id: string, text: string) => { sent.push(text); return { conversationId: 'r1', messageId: 'm', duplicate: false }; },
    conversations: async () => ({ items: [] }),
  } as unknown as CoreClient;
  const app = new TooApp(client, storeStub());

  await Promise.all([app.sendMessage('pierwsza'), app.sendMessage('druga')]);

  assert.equal(assumptions, 1, 'zalozRozmowe wywołane dokładnie raz');
  assert.equal(app.conversation.conversationId, 'r1');
  assert.equal(app.conversation.bubbles.length, 2);
  assert.deepEqual(sent.sort(), ['druga', 'pierwsza']);
});

test('otworzRozmowe: nowsze otwarcie wygrywa — starsze nie nadpisuje stanu (wyścig, licznik generacji)', async () => {
  const dA = deferred<{ items: MessageInfo[]; hasMore: boolean }>();
  const client = {
    fullHistory: async (id: string) => (id === 'A' ? dA.p : { items: [message('m1', 'user', 'B-pytanie', 1)], hasMore: false }),
    conversations: async () => ({ items: [] }),
  } as unknown as CoreClient;
  const app = new TooApp(client, storeStub());

  const pA = app.openConversation('A'); // Generacja 1 — czeka.
  const pB = app.openConversation('B'); // Generacja 2 — kończy od razu.
  await pB;
  assert.equal(app.conversation.conversationId, 'B');

  dA.resolve({ items: [message('m0', 'user', 'A-pytanie', 1)], hasMore: false });
  await pA; // Starsze otwarcie ma nieaktualną generację, więc nie nadpisuje stanu.
  assert.equal(app.conversation.conversationId, 'B', 'starsze otworzRozmowe nie nadpisało nowszego');
});

test('otworzRozmowe: fragment z koperty w trakcie pobierania historii zostaje nałożony po zHistorii', async () => {
  const client = {
    fullHistory: async (id: string) => {
      // Fragment strumienia dociera, zanim historia zostanie zbudowana — buforujemy go i nakładamy po odbudowie.
      (app as unknown as { handle(k: Envelope): void }).handle(fragmentEnvelope(id, 0, 'strumień-tekst'));
      return { items: [message('m1', 'user', 'pytanie', 1)], hasMore: false };
    },
    conversations: async () => ({ items: [] }),
  } as unknown as CoreClient;
  const app = new TooApp(client, storeStub());

  await app.openConversation('r1');

  const answer = app.conversation.bubbles.find((d) => d.role === 'assistant');
  assert.ok(answer, 'fragment strumienia nie przepadł');
  assert.equal(answer.text, 'strumień-tekst');
  assert.equal(answer.state, 'stream');
});

test('odswiezStan: wywołanie w trakcie trwającego żądania nie przepada — jest powtarzane (flaga ponów)', async () => {
  let calls = 0;
  const gate = deferred<void>();
  const client = {
    state: async () => {
      calls += 1;
      if (calls === 1) await gate.p; // Pierwsze żądanie trzymamy, drugie wywołanie w tym czasie ma być zapamiętane.
      return { pendingDecisions: 0 };
    },
    decisions: async () => ({ items: [] }),
    conversations: async () => ({ items: [] }),
  } as unknown as CoreClient;
  const app = new TooApp(client, storeStub());
  app.identity = { deviceId: 'd', keys: {} } as never;

  const first = app.refreshState();
  const second = app.refreshState(); // W trakcie pierwszego, następnie ustawia „ponów”.
  gate.resolve();
  await Promise.all([first, second]);
  // To jest mikrozadanie na powtórzenie z finally.
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(calls, 2, 'zgubione odświeżenie zostało powtórzone');
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
