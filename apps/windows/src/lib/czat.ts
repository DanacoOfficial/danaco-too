// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Stan rozmowy: czyste funkcje — scalanie strumienia chat.chunk / chat.end.
import type { ChatChunk, ChatEnd, MessageInfo } from '@danaco-too/contract';

export interface WiadomoscUi {
  id: string;
  rola: 'user' | 'assistant' | 'system';
  tekst: string;
  status: 'trwa' | 'complete' | 'interrupted' | 'failed';
  /** Indeksy fragmentów już dołączonych (odporność na powtórzenia po wznowieniu). */
  indeksy: number[];
}

export interface StanRozmowy {
  id: string;
  wiadomosci: WiadomoscUi[];
}

export const pustaRozmowa = (id: string): StanRozmowy => ({ id, wiadomosci: [] });

export function zHistorii(id: string, items: MessageInfo[]): StanRozmowy {
  return {
    id,
    wiadomosci: items.map((m) => ({
      id: m.messageId,
      rola: (m.role === 'user' || m.role === 'assistant' ? m.role : 'system') as WiadomoscUi['rola'],
      tekst: m.text,
      status: m.status === 'interrupted' || m.status === 'failed' ? m.status : 'complete',
      indeksy: [],
    })),
  };
}

export function dodajWiadomoscUzytkownika(s: StanRozmowy, id: string, tekst: string): StanRozmowy {
  if (s.wiadomosci.some((w) => w.id === id)) return s;
  return { ...s, wiadomosci: [...s.wiadomosci, { id, rola: 'user', tekst, status: 'complete', indeksy: [] }] };
}

const idStrumienia = (rozmowa: string): string => `strumien:${rozmowa}`;

export function zastosujFragment(s: StanRozmowy, c: ChatChunk): StanRozmowy {
  if (c.conversationId !== s.id) return s;
  const id = idStrumienia(c.conversationId);
  const lista = [...s.wiadomosci];
  let i = lista.findIndex((w) => w.id === id && w.status === 'trwa');
  if (i < 0) {
    lista.push({ id, rola: 'assistant', tekst: '', status: 'trwa', indeksy: [] });
    i = lista.length - 1;
  }
  const w = lista[i]!;
  if (w.indeksy.includes(c.index)) return s;
  lista[i] = { ...w, tekst: w.tekst + c.text, indeksy: [...w.indeksy, c.index] };
  return { ...s, wiadomosci: lista };
}

export function zastosujKoniec(s: StanRozmowy, e: ChatEnd): StanRozmowy {
  if (e.conversationId !== s.id) return s;
  const id = idStrumienia(e.conversationId);
  const n = s.wiadomosci.findIndex((w) => w.id === id && w.status === 'trwa');
  if (n < 0) return s;
  const lista = [...s.wiadomosci];
  lista[n] = { ...lista[n]!, id: `${id}:${n}`, status: e.reason };
  return { ...s, wiadomosci: lista };
}

export const odpowiedzTrwa = (s: StanRozmowy): boolean => s.wiadomosci.some((w) => w.status === 'trwa');
