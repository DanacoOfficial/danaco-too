// Wspólne typy interfejsu: kontekst aplikacji udostępniany ekranom.
import type { Envelope, SystemSnapshot } from '@danaco-too/contract';
import type { KlientRdzenia } from '../core/klient.ts';
import type { Tozsamosc } from '../core/magazyn.ts';
import type { StanRozmowy } from '../core/rozmowa.ts';

export type StanPolaczenia = 'laczenie' | 'ok' | 'offline';
export type NazwaEkranu = 'rozmowa' | 'historia' | 'decyzje' | 'dziennik' | 'aplikacje' | 'ustawienia';

export interface Aplikacja {
  readonly klient: KlientRdzenia;
  tozsamosc: Tozsamosc | null;
  polaczenie: StanPolaczenia;
  migawka: SystemSnapshot | null;
  rozmowa: StanRozmowy;
  /** Przejście do ekranu (zmienia hash adresu). */
  idz(ekran: NazwaEkranu): void;
  toast(tekst: string, rodzaj?: 'info' | 'blad'): void;
  /** Nasłuch kopert ze strumienia zdarzeń; zwraca funkcję wypisującą. */
  nasluchuj(funkcja: (koperta: Envelope) => void): () => void;
  /** Nasłuch zmiany stanu połączenia lub migawki. */
  naZmianie(funkcja: () => void): () => void;
  /** Odświeża migawkę stanu rdzenia (GET /api/stan). */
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
export type MontujEkran = (aplikacja: Aplikacja, korzen: HTMLElement) => Odmontuj | void;
