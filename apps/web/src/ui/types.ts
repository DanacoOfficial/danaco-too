// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/types.ts
// Responsibility:   Implements types.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Wspólne typy interfejsu: kontekst aplikacji udostępniany ekranom.
import type { ConversationInfo, Envelope, SystemSnapshot } from '@danaco-too/contract';
import type { CoreClient } from '../core/client.ts';
import type { Identity } from '../core/storage.ts';
import type { ConversationState } from '../core/conversation.ts';

export type ConnectionState = 'connecting' | 'ok' | 'offline';
export type Transport = 'ws' | 'sse' | null;
export type ScreenName =
  | 'conversation' | 'history' | 'context' | 'decisions' | 'messages' | 'memory' | 'log' | 'apps' | 'settings' | 'more';

export interface App {
  readonly client: CoreClient;
  identity: Identity | null;
  connection: ConnectionState;
  /** Pole wskazuje kanał zdarzeń w użyciu: WebSocket (główny) albo SSE (zapas). */
  transport: Transport;
  snapshot: SystemSnapshot | null;
  conversation: ConversationState;
  coreVersion: string;
  firstDecision: { id: string; title: string } | null;
  recentConversations: ConversationInfo[];
  /** Przejście do ekranu (zmienia hash adresu); `subpath` dla ustawień, na przykład „accesses”. */
  go(appScreen: ScreenName, subpath?: string): void;
  toast(text: string, kind?: 'info' | 'error'): void;
  /** Nasłuch kopert ze strumienia zdarzeń; zwraca funkcję wypisującą. */
  listen(fn: (envelope: Envelope) => void): () => void;
  /** Metoda nasłuchuje zmiany stanu połączenia lub migawki. */
  onChange(fn: () => void): () => void;
  /** Odświeża migawkę stanu rdzenia (GET /api/status). */
  refreshState(): Promise<void>;
  /** Rejestracja kodem jednorazowym; zgłasza BladRdzenia. */
  pair(code: string, name: string): Promise<void>;
  /** Metoda wylogowuje lokalnie: usuwa klucz i wraca do parowania. */
  forgetDevice(): Promise<void>;
  /** Otwiera istniejącą rozmowę z historii. */
  openConversation(id: string): Promise<void>;
  newConversation(): void;
  sendMessage(text: string): Promise<void>;
  retryMessage(id: string): Promise<void>;
}

export type Unmount = () => void;
export type MountScreen = (app: App, root: HTMLElement, subpath: string) => Unmount | void;

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
