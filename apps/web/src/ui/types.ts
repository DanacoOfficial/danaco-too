// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Wspólne typy interfejsu: kontekst aplikacji udostępniany ekranom.
import type { ConversationInfo, Envelope, SystemSnapshot } from '@danaco-too/contract';
import type { KlientRdzenia } from '../core/client.ts';
import type { Tozsamosc } from '../core/storage.ts';
import type { StanRozmowy } from '../core/conversation.ts';

export type StanPolaczenia = 'laczenie' | 'ok' | 'offline';
export type Transport = 'ws' | 'sse' | null;
export type NazwaEkranu =
  | 'rozmowa' | 'historia' | 'kontekst' | 'decyzje' | 'wiadomosci' | 'pamiec' | 'dziennik' | 'aplikacje' | 'ustawienia' | 'wiecej';

export interface Aplikacja {
  readonly klient: KlientRdzenia;
  tozsamosc: Tozsamosc | null;
  polaczenie: StanPolaczenia;
  /** Kanał zdarzeń w użyciu: WebSocket (główny) albo SSE (zapas). */
  transport: Transport;
  migawka: SystemSnapshot | null;
  rozmowa: StanRozmowy;
  wersjaRdzenia: string;
  pierwszaDecyzja: { id: string; title: string } | null;
  ostatnieRozmowy: ConversationInfo[];
  /** Przejście do ekranu (zmienia hash adresu); `podsciezka` dla ustawień, np. „dostepy”. */
  idz(ekran: NazwaEkranu, podsciezka?: string): void;
  toast(tekst: string, rodzaj?: 'info' | 'blad'): void;
  /** Nasłuch kopert ze strumienia zdarzeń; zwraca funkcję wypisującą. */
  nasluchuj(funkcja: (koperta: Envelope) => void): () => void;
  /** Nasłuch zmiany stanu połączenia lub migawki. */
  naZmianie(funkcja: () => void): () => void;
  /** Odświeża migawkę stanu rdzenia (GET /api/status). */
  odswiezStan(): Promise<void>;
  /** Rejestracja kodem jednorazowym; zgłasza BladRdzenia. */
  sparuj(kod: string, nazwa: string): Promise<void>;
  /** Wylogowanie lokalne: usunięcie klucza i powrót do parowania. */
  zapomnijUrzadzenie(): Promise<void>;
  /** Otwiera istniejącą rozmowę z historii. */
  otworzRozmowe(id: string): Promise<void>;
  nowaRozmowa(): void;
  wyslijWiadomosc(tekst: string): Promise<void>;
  ponowWiadomosc(id: string): Promise<void>;
}

export type Odmontuj = () => void;
export type MontujEkran = (aplikacja: Aplikacja, korzen: HTMLElement, podsciezka: string) => Odmontuj | void;
