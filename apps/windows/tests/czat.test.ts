// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { describe, expect, it } from 'vitest';
import { dodajWiadomoscUzytkownika, pustaRozmowa, zastosujFragment, zastosujKoniec, zHistorii } from '../src/lib/czat';

const c = (index: number, text: string, conversationId = 'r1') => ({ conversationId, index, text });

describe('strumień rozmowy', () => {
  it('skleja fragmenty w jedną wiadomość asystenta i kończy ją', () => {
    let s = pustaRozmowa('r1');
    s = zastosujFragment(s, c(0, 'Dzień '));
    s = zastosujFragment(s, c(1, 'dobry'));
    expect(s.wiadomosci).toHaveLength(1);
    expect(s.wiadomosci[0]).toMatchObject({ rola: 'assistant', tekst: 'Dzień dobry', status: 'trwa' });
    s = zastosujKoniec(s, { conversationId: 'r1', reason: 'complete', chunks: 2 });
    expect(s.wiadomosci[0]!.status).toBe('complete');
  });

  it('ignoruje powtórzony fragment (wznowienie od lastEventId)', () => {
    let s = pustaRozmowa('r1');
    s = zastosujFragment(s, c(0, 'a'));
    s = zastosujFragment(s, c(0, 'a'));
    s = zastosujFragment(s, c(1, 'b'));
    expect(s.wiadomosci[0]!.tekst).toBe('ab');
  });

  it('ignoruje zdarzenia innej rozmowy', () => {
    const s = pustaRozmowa('r1');
    expect(zastosujFragment(s, c(0, 'x', 'r2'))).toBe(s);
    expect(zastosujKoniec(s, { conversationId: 'r2', reason: 'complete', chunks: 0 })).toBe(s);
  });

  it('kolejna odpowiedź po zakończeniu tworzy nową wiadomość', () => {
    let s = pustaRozmowa('r1');
    s = zastosujFragment(s, c(0, 'pierwsza'));
    s = zastosujKoniec(s, { conversationId: 'r1', reason: 'interrupted', chunks: 1 });
    s = zastosujFragment(s, c(0, 'druga'));
    expect(s.wiadomosci.map((w) => w.tekst)).toEqual(['pierwsza', 'druga']);
    expect(s.wiadomosci[0]!.status).toBe('interrupted');
  });

  it('wiadomość użytkownika nie dubluje się po tym samym id', () => {
    let s = pustaRozmowa('r1');
    s = dodajWiadomoscUzytkownika(s, 'k1', 'Cześć');
    s = dodajWiadomoscUzytkownika(s, 'k1', 'Cześć');
    expect(s.wiadomosci).toHaveLength(1);
  });

  it('historia mapuje role i statusy', () => {
    const s = zHistorii('r1', [
      { messageId: 'm1', seq: 1, role: 'user', text: 'a', status: 'complete', createdAt: 't' },
      { messageId: 'm2', seq: 2, role: 'assistant', text: 'b', status: 'failed', createdAt: 't' },
    ]);
    expect(s.wiadomosci.map((w) => [w.rola, w.status])).toEqual([['user', 'complete'], ['assistant', 'failed']]);
  });
});
