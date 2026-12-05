// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/conversation.test.ts
// Responsibility:   Implements conversation.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addUserMessage, inProgressAnswerIndex, MAX_HISTORY_PAGES, retryDelayMs, markSent, emptyConversation, collectHistory, fromHistory,
  finishAnswer, applyFragment,
  type ConversationState,
} from '../src/core/conversation.ts';

const base: ConversationState = { ...emptyConversation, conversationId: 'r1' };

test('fragmenty odpowiedzi składają się w jeden dymek i kończą się statusem', () => {
  let s = addUserMessage(base, 'u1', 'Cześć', '10:00');
  s = markSent(s, 'u1', true);
  s = applyFragment(s, 'r1', 0, 'Dzień ', '10:00');
  s = applyFragment(s, 'r1', 1, 'dobry', '10:00');
  assert.equal(s.bubbles.length, 2);
  assert.equal(s.bubbles[1]!.text, 'Dzień dobry');
  assert.equal(s.bubbles[1]!.state, 'stream');
  s = finishAnswer(s, 'r1', 'complete', '10:01');
  assert.equal(s.bubbles[1]!.state, 'complete');
});

test('duplikat fragmentu (ponowna dostawa po wznowieniu) jest pomijany', () => {
  let s = applyFragment(base, 'r1', 0, 'A', '10:00');
  s = applyFragment(s, 'r1', 1, 'B', '10:00');
  s = applyFragment(s, 'r1', 1, 'B', '10:00');
  s = applyFragment(s, 'r1', 0, 'A', '10:00');
  assert.equal(s.bubbles[0]!.text, 'AB');
});

test('zdarzenia innej rozmowy są ignorowane', () => {
  const s = applyFragment(base, 'other', 0, 'X', '10:00');
  assert.equal(s.bubbles.length, 0);
  assert.equal(finishAnswer(base, 'other', 'failed', '10:00').bubbles.length, 0);
});

test('zakończenie błędem bez fragmentów tworzy dymek z błędem', () => {
  const s = finishAnswer(base, 'r1', 'failed', '10:00');
  assert.equal(s.bubbles[0]!.state, 'failed');
});

test('nieudana wysyłka oznacza dymek użytkownika jako błąd', () => {
  let s = addUserMessage(base, 'u1', 'x', '10:00');
  s = markSent(s, 'u1', false);
  assert.equal(s.bubbles[0]!.state, 'error');
});

test('historia z rdzenia: pomija role systemowe i mapuje statusy', () => {
  const s = fromHistory('r1', [
    { messageId: 'a', role: 'user', text: 'p', status: 'complete', createdAt: '2026-10-14T10:00:00Z' },
    { messageId: 'b', role: 'assistant', text: 'o', status: 'interrupted', createdAt: '2026-10-14T10:00:05Z' },
    { messageId: 'c', role: 'system', text: 's', status: 'complete', createdAt: '2026-10-14T10:00:06Z' },
  ]);
  assert.equal(s.bubbles.length, 2);
  assert.equal(s.bubbles[0]!.state, 'sent');
  assert.equal(s.bubbles[1]!.state, 'interrupted');
});

test('opóźnienie ponowień rośnie wykładniczo do 30 s', () => {
  assert.deepEqual([0, 1, 2, 3, 10].map(retryDelayMs), [1000, 2000, 4000, 8000, 30000]);
});

// Poniższe testy sprawdzają ustalenie „Wysłanie w trakcie strumienia rozbija odpowiedź”: wiadomość użytkownika w trakcie strumienia nie dzieli odpowiedzi.

test('wiadomość użytkownika w trakcie strumienia: kolejne fragmenty dopisują się do właściwego dymku asystenta', () => {
  let s = addUserMessage(base, 'u1', 'Pierwsze', '10:00');
  s = applyFragment(s, 'r1', 0, 'Odpowiedź ', '10:00');
  s = addUserMessage(s, 'u2', 'Drugie, w trakcie odpowiedzi', '10:00');
  s = applyFragment(s, 'r1', 1, 'trwa', '10:01');
  assert.equal(s.bubbles.length, 3, 'odpowiedź nie rozpada się na dwa dymki');
  assert.equal(s.bubbles[1]!.text, 'Odpowiedź trwa');
  assert.equal(s.bubbles[1]!.state, 'stream');
  assert.equal(s.bubbles[2]!.role, 'user');
});

test('chat.end zamyka dymek odpowiedzi w toku, a nie ostatni dymek listy', () => {
  let s = addUserMessage(base, 'u1', 'Pierwsze', '10:00');
  s = applyFragment(s, 'r1', 0, 'Odpowiedź', '10:00');
  s = addUserMessage(s, 'u2', 'Drugie', '10:00');
  s = finishAnswer(s, 'r1', 'complete', '10:01');
  assert.equal(s.bubbles[1]!.state, 'complete');
  assert.equal(s.bubbles[2]!.state, 'sending', 'dymek użytkownika pozostaje nietknięty');
  assert.equal(s.bubbles.length, 3, 'chat.end nie dokłada dymku błędu, gdy odpowiedź była w toku');
  // Kolejna tura po zamknięciu pierwszej zakłada nowy dymek za wiadomością użytkownika.
  s = applyFragment(s, 'r1', 0, 'Druga odpowiedź', '10:02');
  assert.equal(s.bubbles.length, 4);
  assert.equal(s.bubbles[3]!.text, 'Druga odpowiedź');
  assert.equal(s.bubbles[1]!.text, 'Odpowiedź');
});

test('przerwanie i błąd odpowiedzi w toku dotyczą właściwego dymku', () => {
  let s = applyFragment(addUserMessage(base, 'u1', 'A', '10:00'), 'r1', 0, 'x', '10:00');
  s = addUserMessage(s, 'u2', 'B', '10:00');
  assert.equal(finishAnswer(s, 'r1', 'interrupted', '10:01').bubbles[1]!.state, 'interrupted');
  assert.equal(finishAnswer(s, 'r1', 'failed', '10:01').bubbles[1]!.state, 'failed');
  assert.equal(inProgressAnswerIndex(s), 1);
});

test('duplikat fragmentu po wznowieniu jest pomijany także, gdy za odpowiedzią jest wiadomość użytkownika', () => {
  let s = applyFragment(base, 'r1', 0, 'A', '10:00');
  s = applyFragment(s, 'r1', 1, 'B', '10:00');
  s = addUserMessage(s, 'u2', 'x', '10:00');
  s = applyFragment(s, 'r1', 1, 'B', '10:00');
  assert.equal(s.bubbles[0]!.text, 'AB');
  assert.equal(s.bubbles.length, 2);
});

// Poniższe testy sprawdzają ustalenie „Historia ładuje tylko pierwszą stronę”: seq w modelu i stronicowanie historii.

test('historia z rdzenia zachowuje seq wiadomości w dymkach', () => {
  const s = fromHistory('r1', [
    { messageId: 'a', seq: 4, role: 'user', text: 'p', status: 'complete', createdAt: '2026-10-14T10:00:00Z' },
    { messageId: 'b', role: 'assistant', text: 'o', status: 'complete', createdAt: '2026-10-14T10:00:05Z' },
  ]);
  assert.equal(s.bubbles[0]!.seq, 4);
  assert.equal('seq' in s.bubbles[1]!, false);
});

test('zbierzHistorie: strony do braku hasMore, po = seq ostatniej wiadomości, w wyniku koniec rozmowy', async () => {
  const calls: number[] = [];
  const result = await collectHistory<{ seq: number }>(async (after) => {
    calls.push(after);
    const od = after + 1;
    return { items: Array.from({ length: 5 }, (_, i) => ({ seq: od + i })), hasMore: after < 10 };
  }, 8);
  assert.deepEqual(calls, [0, 5, 10]);
  assert.deepEqual(result.items.map((w) => w.seq), [8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(result.hasMore, false);
});

test('zbierzHistorie: bezwzględny limit stron chroni przed pętlą, a brak seq przerywa pobieranie', async () => {
  let pages = 0;
  const withoutEnd = await collectHistory<{ seq: number }>(async (after) => { pages += 1; return { items: [{ seq: after + 1 }], hasMore: true }; });
  assert.equal(pages, MAX_HISTORY_PAGES);
  assert.equal(withoutEnd.hasMore, true);
  let calls = 0;
  const withoutSeq = await collectHistory<{ seq?: number }>(async () => { calls += 1; return { items: [{}], hasMore: true }; });
  assert.equal(calls, 1);
  assert.equal(withoutSeq.hasMore, true);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
