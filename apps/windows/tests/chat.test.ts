// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/tests/chat.test.ts
// Responsibility:   Implements chat.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import { describe, expect, it } from 'vitest';
import { addUserMessage, emptyConversation, applyFragment, applyEnd, fromHistory } from '../src/lib/chat';

const c = (index: number, text: string, conversationId = 'r1') => ({ conversationId, index, text });

describe('strumień rozmowy', () => {
  it('skleja fragmenty w jedną wiadomość asystenta i kończy ją', () => {
    let s = emptyConversation('r1');
    s = applyFragment(s, c(0, 'Dzień '));
    s = applyFragment(s, c(1, 'dobry'));
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0]).toMatchObject({ role: 'assistant', text: 'Dzień dobry', status: 'ongoing' });
    s = applyEnd(s, { conversationId: 'r1', reason: 'complete', chunks: 2 });
    expect(s.messages[0]!.status).toBe('complete');
  });

  it('ignoruje powtórzony fragment (wznowienie od lastEventId)', () => {
    let s = emptyConversation('r1');
    s = applyFragment(s, c(0, 'a'));
    s = applyFragment(s, c(0, 'a'));
    s = applyFragment(s, c(1, 'b'));
    expect(s.messages[0]!.text).toBe('ab');
  });

  it('ignoruje zdarzenia innej rozmowy', () => {
    const s = emptyConversation('r1');
    expect(applyFragment(s, c(0, 'x', 'r2'))).toBe(s);
    expect(applyEnd(s, { conversationId: 'r2', reason: 'complete', chunks: 0 })).toBe(s);
  });

  it('kolejna odpowiedź po zakończeniu tworzy nową wiadomość', () => {
    let s = emptyConversation('r1');
    s = applyFragment(s, c(0, 'pierwsza'));
    s = applyEnd(s, { conversationId: 'r1', reason: 'interrupted', chunks: 1 });
    s = applyFragment(s, c(0, 'druga'));
    expect(s.messages.map((w) => w.text)).toEqual(['pierwsza', 'druga']);
    expect(s.messages[0]!.status).toBe('interrupted');
  });

  it('wiadomość użytkownika nie dubluje się po tym samym id', () => {
    let s = emptyConversation('r1');
    s = addUserMessage(s, 'k1', 'Cześć');
    s = addUserMessage(s, 'k1', 'Cześć');
    expect(s.messages).toHaveLength(1);
  });

  it('historia mapuje role i statusy', () => {
    const s = fromHistory('r1', [
      { messageId: 'm1', seq: 1, role: 'user', text: 'a', status: 'complete', createdAt: 't' },
      { messageId: 'm2', seq: 2, role: 'assistant', text: 'b', status: 'failed', createdAt: 't' },
    ]);
    expect(s.messages.map((w) => [w.role, w.status])).toEqual([['user', 'complete'], ['assistant', 'failed']]);
  });
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
