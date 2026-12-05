// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/lib/core.ts
// Responsibility:   Implements core.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Klient API rdzenia. Żądania podpisuje i wysyła Rust (polecenie `core_request`).
import type {
  AutonomyList,
  ConversationInfo,
  ConversationList,
  DecisionInfo,
  DecisionList,
  MessageAccepted,
  MessageInfo,
  MessageList,
} from '@danaco-too/contract';
import { collectHistory } from '../../../web/src/core/conversation.ts';
import { call } from './tauri-call';
import { HISTORY_PAGE_SIZE } from './config';

export interface HttpResult {
  status: number;
  body: string;
}

export class CoreError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'CoreError';
  }
}

export type RequestFunction = (method: string, target: string, body?: string) => Promise<HttpResult>;

const defaultRequest: RequestFunction = (method, target, body) =>
  call<HttpResult>('core_request', { method, target, body: body ?? null });

/** Zamienia odpowiedź HTTP na obiekt albo CoreError (kształt błędu: {code, message, status:"error"}). */
export function unpack<T>(w: HttpResult): T {
  let data: unknown = null;
  try {
    data = w.body ? JSON.parse(w.body) : null;
  } catch {
    data = null;
  }
  if (w.status >= 400) {
    const b = (data ?? {}) as { code?: string; message?: string };
    throw new CoreError(b.code ?? 'E_HTTP', b.message ?? `Rdzeń odpowiedział kodem ${w.status}`, w.status);
  }
  return data as T;
}

export class CoreApi {
  constructor(private readonly request: RequestFunction = defaultRequest) {}

  private async invoke<T>(method: string, target: string, body?: unknown): Promise<T> {
    return unpack<T>(await this.request(method, target, body === undefined ? undefined : JSON.stringify(body)));
  }

  conversations(): Promise<ConversationList> {
    return this.invoke('GET', '/api/conversations');
  }
  createConversation(title?: string): Promise<ConversationInfo> {
    return this.invoke('POST', '/api/conversations', title ? { title } : {});
  }
  /** Jedna strona historii (po = seq ostatniej wiadomości poprzedniej strony); zgodne wstecz z dotychczasowym użyciem. */
  historyItems(id: string, after = 0): Promise<MessageList> {
    return this.invoke('GET', `/api/conversations/${encodeURIComponent(id)}/messages?after=${after}&limit=${HISTORY_PAGE_SIZE}`);
  }
  /** Metoda pobiera całą rozmowę: kolejne strony, dopóki hasMore; w wyniku jest koniec rozmowy (do 2000 ostatnich wiadomości). */
  async fullHistory(id: string): Promise<MessageList> {
    const result = await collectHistory<MessageInfo>((after) => this.historyItems(id, after));
    return { conversationId: id, items: result.items, hasMore: result.hasMore };
  }
  send(id: string, text: string, clientId: string): Promise<MessageAccepted> {
    return this.invoke('POST', `/api/conversations/${encodeURIComponent(id)}/messages`, { text, clientId });
  }
  decisions(): Promise<DecisionList> {
    return this.invoke('GET', '/api/decisions?status=pending');
  }
  showDecisionsInSession(id: string): Promise<unknown> {
    return this.invoke('POST', `/api/decisions/${encodeURIComponent(id)}/show-in-session`, {});
  }
  autonomy(): Promise<AutonomyList> {
    return this.invoke('GET', '/api/autonomy');
  }
  changeAutonomy(category: string, level: number): Promise<unknown> {
    return this.invoke('PUT', `/api/autonomy/${encodeURIComponent(category)}`, { level });
  }
}

export type { DecisionInfo };

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
