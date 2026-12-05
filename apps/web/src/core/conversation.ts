// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/core/conversation.ts
// Responsibility:   Implements conversation.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Model rozmowy: lista dymków z odpowiedzią strumieniową (reduktor czysty, testowany jednostkowo).

export type BubbleRole = 'user' | 'assistant' | 'system';
export type BubbleState = 'sending' | 'sent' | 'error' | 'stream' | 'complete' | 'interrupted' | 'failed';

export interface Bubble {
  id: string;
  role: BubbleRole;
  text: string;
  state: BubbleState;
  time: string;
  /** Kolejny oczekiwany numer fragmentu odpowiedzi (kontrola duplikatów i kolejności). */
  nextFragment?: number;
  /** Numer wiadomości w rdzeniu (kursor stronicowania historii); brak w dymkach jeszcze niezapisanych. */
  seq?: number;
}

export interface ConversationState {
  conversationId: string | null;
  bubbles: Bubble[];
}

export const emptyConversation: ConversationState = { conversationId: null, bubbles: [] };

export function shortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

export function addUserMessage(state: ConversationState, id: string, text: string, time: string): ConversationState {
  return { ...state, bubbles: [...state.bubbles, { id, role: 'user', text, state: 'sending', time }] };
}

export function markSent(state: ConversationState, id: string, sent: boolean): ConversationState {
  return { ...state, bubbles: state.bubbles.map((d) => (d.id === id ? { ...d, state: sent ? 'sent' : 'error' } : d)) };
}

/** Indeks dymku asystenta w toku (stan „strumień”) — szukany w całej liście, bo nowa wiadomość użytkownika może trafić za odpowiedź. */
export function inProgressAnswerIndex(state: ConversationState): number {
  for (let i = state.bubbles.length - 1; i >= 0; i -= 1) {
    const d = state.bubbles[i]!;
    if (d.role === 'assistant' && d.state === 'stream') return i;
  }
  return -1;
}

export function lastAnswerBubble(state: ConversationState): Bubble | undefined {
  return state.bubbles[inProgressAnswerIndex(state)];
}

function swap(state: ConversationState, index: number, bubble: Bubble): ConversationState {
  return { ...state, bubbles: state.bubbles.map((d, i) => (i === index ? bubble : d)) };
}

/**
 * Fragment odpowiedzi: dopisuje do dymku w toku (gdziekolwiek na liście) albo zakłada nowy na końcu.
 * Duplikaty (index < oczekiwany) są pomijane. Rdzeń prowadzi w rozmowie jedną turę naraz, więc dymek w toku jest jeden.
 */
export function applyFragment(state: ConversationState, conversationId: string, index: number, text: string, time: string): ConversationState {
  if (state.conversationId !== conversationId) return state;
  const i = inProgressAnswerIndex(state);
  if (i >= 0) {
    const current = state.bubbles[i]!;
    if (index < (current.nextFragment ?? 0)) return state;
    return swap(state, i, { ...current, text: current.text + text, nextFragment: index + 1 });
  }
  const next: Bubble = { id: `odp-${state.bubbles.length}-${index}`, role: 'assistant', text, state: 'stream', time, nextFragment: index + 1 };
  return { ...state, bubbles: [...state.bubbles, next] };
}

/** Koniec odpowiedzi: zamyka dymek w toku (właściwy, nawet gdy za nim jest już wiadomość użytkownika). */
export function finishAnswer(state: ConversationState, conversationId: string, reason: 'complete' | 'interrupted' | 'failed', time: string): ConversationState {
  if (state.conversationId !== conversationId) return state;
  const i = inProgressAnswerIndex(state);
  if (i < 0) {
    if (reason === 'failed') {
      return { ...state, bubbles: [...state.bubbles, { id: `odp-${state.bubbles.length}-error`, role: 'assistant', text: '', state: 'failed', time }] };
    }
    return state;
  }
  return swap(state, i, { ...state.bubbles[i]!, state: reason });
}

export interface HistoryMessage {
  messageId: string;
  /** Numer wiadomości w rdzeniu (rosnący; kursor `po` kolejnej strony historii). */
  seq?: number;
  role: string;
  text: string;
  status: string;
  createdAt: string;
}

export function fromHistory(conversationId: string, messages: HistoryMessage[]): ConversationState {
  const bubbles: Bubble[] = messages
    .filter((w) => w.role === 'user' || w.role === 'assistant')
    .map((w) => ({
      id: w.messageId,
      ...(typeof w.seq === 'number' ? { seq: w.seq } : {}),
      role: w.role as BubbleRole,
      text: w.text,
      state: (w.role === 'user' ? 'sent' : w.status === 'interrupted' || w.status === 'failed' ? w.status : 'complete') as BubbleState,
      time: shortTime(w.createdAt),
    }));
  return { conversationId, bubbles };
}

/** Odstępy ponawiania połączenia strumienia: 1 s, 2 s, 4 s … do 30 s. */
export function retryDelayMs(attempt: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, attempt));
}

/** Ile ostatnich wiadomości rozmowy trzymamy w stanie po pobraniu historii (limit bezpieczeństwa pamięci i czasu). */
export const MAX_HISTORY_MESSAGES = 2000;
/** Bezwzględny limit stron jednego pobrania (zabezpieczenie przed pętlą, gdyby rdzeń stale zgłaszał hasMore). */
export const MAX_HISTORY_PAGES = 100;

export interface HistoryPage<W> {
  items: W[];
  hasMore: boolean;
}

/**
 * Pobiera historię rozmowy stronami (po = seq ostatniej wiadomości poprzedniej strony), dopóki rdzeń zgłasza `hasMore`.
 * W wyniku zostaje koniec rozmowy: co najwyżej `max` ostatnich wiadomości. `hasMore: true` w wyniku znaczy, że pobieranie
 * przerwał limit stron albo brak numeru `seq` (wtedy koniec rozmowy nie jest pewny).
 */
export async function collectHistory<W extends { seq?: number }>(
  download: (after: number) => Promise<HistoryPage<W>>,
  max: number = MAX_HISTORY_MESSAGES,
): Promise<HistoryPage<W>> {
  let all: W[] = [];
  let after = 0;
  for (let page = 0; page < MAX_HISTORY_PAGES; page += 1) {
    const result = await download(after);
    all = all.concat(result.items);
    if (all.length > max) all = all.slice(all.length - max);
    if (!result.hasMore) return { items: all, hasMore: false };
    const last = result.items[result.items.length - 1]?.seq;
    if (typeof last !== 'number' || last <= after) return { items: all, hasMore: true };
    after = last;
  }
  return { items: all, hasMore: true };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
