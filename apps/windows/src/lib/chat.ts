// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/lib/chat.ts
// Responsibility:   Implements chat.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Stan rozmowy: czyste funkcje — scalanie strumienia chat.chunk / chat.end.
import type { ChatChunk, ChatEnd, MessageInfo } from '@danaco-too/contract';

export interface MessageUi {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  status: 'ongoing' | 'complete' | 'interrupted' | 'failed';
  /** Pole zawiera indeksy fragmentów już dołączonych (odporność na powtórzenia po wznowieniu). */
  indexes: number[];
}

export interface ConversationState {
  id: string;
  messages: MessageUi[];
}

export const emptyConversation = (id: string): ConversationState => ({ id, messages: [] });

export function fromHistory(id: string, items: MessageInfo[]): ConversationState {
  return {
    id,
    messages: items.map((m) => ({
      id: m.messageId,
      role: (m.role === 'user' || m.role === 'assistant' ? m.role : 'system') as MessageUi['role'],
      text: m.text,
      status: m.status === 'interrupted' || m.status === 'failed' ? m.status : 'complete',
      indexes: [],
    })),
  };
}

export function addUserMessage(s: ConversationState, id: string, text: string): ConversationState {
  if (s.messages.some((w) => w.id === id)) return s;
  return { ...s, messages: [...s.messages, { id, role: 'user', text, status: 'complete', indexes: [] }] };
}

const streamId = (conversation: string): string => `stream:${conversation}`;

export function applyFragment(s: ConversationState, c: ChatChunk): ConversationState {
  if (c.conversationId !== s.id) return s;
  const id = streamId(c.conversationId);
  const list = [...s.messages];
  let i = list.findIndex((w) => w.id === id && w.status === 'ongoing');
  if (i < 0) {
    list.push({ id, role: 'assistant', text: '', status: 'ongoing', indexes: [] });
    i = list.length - 1;
  }
  const w = list[i]!;
  if (w.indexes.includes(c.index)) return s;
  list[i] = { ...w, text: w.text + c.text, indexes: [...w.indexes, c.index] };
  return { ...s, messages: list };
}

export function applyEnd(s: ConversationState, e: ChatEnd): ConversationState {
  if (e.conversationId !== s.id) return s;
  const id = streamId(e.conversationId);
  const n = s.messages.findIndex((w) => w.id === id && w.status === 'ongoing');
  if (n < 0) return s;
  const list = [...s.messages];
  list[n] = { ...list[n]!, id: `${id}:${n}`, status: e.reason };
  return { ...s, messages: list };
}

export const answerOngoing = (s: ConversationState): boolean => s.messages.some((w) => w.status === 'ongoing');

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
