// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Klient API rdzenia. Żądania podpisuje i wysyła Rust (polecenie `rdzen_zadanie`).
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
import { zbierzHistorie } from '../../../web/src/core/conversation.ts';
import { wywolaj } from './bridge';

export interface WynikHttp {
  status: number;
  body: string;
}

export class BladRdzenia extends Error {
  constructor(
    readonly kod: string,
    komunikat: string,
    readonly status: number,
  ) {
    super(komunikat);
    this.name = 'BladRdzenia';
  }
}

export type Zadanie = (metoda: string, cel: string, cialo?: string) => Promise<WynikHttp>;

const domyslneZadanie: Zadanie = (metoda, cel, cialo) =>
  wywolaj<WynikHttp>('rdzen_zadanie', { metoda, cel, cialo: cialo ?? null });

/** Zamienia odpowiedź HTTP na obiekt albo BladRdzenia (kształt błędu: {code, message, status:"error"}). */
export function rozpakuj<T>(w: WynikHttp): T {
  let dane: unknown = null;
  try {
    dane = w.body ? JSON.parse(w.body) : null;
  } catch {
    dane = null;
  }
  if (w.status >= 400) {
    const b = (dane ?? {}) as { code?: string; message?: string };
    throw new BladRdzenia(b.code ?? 'E_HTTP', b.message ?? `Rdzeń odpowiedział kodem ${w.status}`, w.status);
  }
  return dane as T;
}

export class RdzenApi {
  constructor(private readonly zadanie: Zadanie = domyslneZadanie) {}

  private async wolaj<T>(metoda: string, cel: string, cialo?: unknown): Promise<T> {
    return rozpakuj<T>(await this.zadanie(metoda, cel, cialo === undefined ? undefined : JSON.stringify(cialo)));
  }

  rozmowy(): Promise<ConversationList> {
    return this.wolaj('GET', '/api/conversations');
  }
  zalozRozmowe(title?: string): Promise<ConversationInfo> {
    return this.wolaj('POST', '/api/conversations', title ? { title } : {});
  }
  /** Jedna strona historii (po = seq ostatniej wiadomości poprzedniej strony); zgodne wstecz z dotychczasowym użyciem. */
  historia(id: string, po = 0): Promise<MessageList> {
    return this.wolaj('GET', `/api/conversations/${encodeURIComponent(id)}/messages?after=${po}&limit=100`);
  }
  /** Cała rozmowa: kolejne strony, dopóki hasMore; w wyniku koniec rozmowy (do 2000 ostatnich wiadomości). */
  async historiaPelna(id: string): Promise<MessageList> {
    const wynik = await zbierzHistorie<MessageInfo>((po) => this.historia(id, po));
    return { conversationId: id, items: wynik.items, hasMore: wynik.hasMore };
  }
  wyslij(id: string, text: string, clientId: string): Promise<MessageAccepted> {
    return this.wolaj('POST', `/api/conversations/${encodeURIComponent(id)}/messages`, { text, clientId });
  }
  decyzje(): Promise<DecisionList> {
    return this.wolaj('GET', '/api/decisions?status=pending');
  }
  pokazDecyzjeWSesji(id: string): Promise<unknown> {
    return this.wolaj('POST', `/api/decisions/${encodeURIComponent(id)}/show-in-session`, {});
  }
  autonomia(): Promise<AutonomyList> {
    return this.wolaj('GET', '/api/autonomy');
  }
  zmienAutonomie(kategoria: string, level: number): Promise<unknown> {
    return this.wolaj('PUT', `/api/autonomy/${encodeURIComponent(kategoria)}`, { level });
  }
}

export type { DecisionInfo };
