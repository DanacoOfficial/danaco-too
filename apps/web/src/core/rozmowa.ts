// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Model rozmowy: lista dymków z odpowiedzią strumieniową (reduktor czysty, testowany jednostkowo).

export type RolaDymku = 'user' | 'assistant' | 'system';
export type StanDymku = 'wysylanie' | 'wyslano' | 'blad' | 'strumien' | 'complete' | 'interrupted' | 'failed';

export interface Dymek {
  id: string;
  rola: RolaDymku;
  tekst: string;
  stan: StanDymku;
  czas: string;
  /** Kolejny oczekiwany numer fragmentu odpowiedzi (kontrola duplikatów i kolejności). */
  nastepnyFragment?: number;
  /** Numer wiadomości w rdzeniu (kursor stronicowania historii); brak w dymkach jeszcze niezapisanych. */
  seq?: number;
}

export interface StanRozmowy {
  rozmowaId: string | null;
  dymki: Dymek[];
}

export const pustaRozmowa: StanRozmowy = { rozmowaId: null, dymki: [] };

export function czasKrotki(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

export function dodajWiadomoscUzytkownika(stan: StanRozmowy, id: string, tekst: string, czas: string): StanRozmowy {
  return { ...stan, dymki: [...stan.dymki, { id, rola: 'user', tekst, stan: 'wysylanie', czas }] };
}

export function oznaczWyslana(stan: StanRozmowy, id: string, wyslano: boolean): StanRozmowy {
  return { ...stan, dymki: stan.dymki.map((d) => (d.id === id ? { ...d, stan: wyslano ? 'wyslano' : 'blad' } : d)) };
}

/** Indeks dymku asystenta w toku (stan „strumień”) — szukany w całej liście, bo nowa wiadomość użytkownika może trafić za odpowiedź. */
export function indeksOdpowiedziWToku(stan: StanRozmowy): number {
  for (let i = stan.dymki.length - 1; i >= 0; i -= 1) {
    const d = stan.dymki[i]!;
    if (d.rola === 'assistant' && d.stan === 'strumien') return i;
  }
  return -1;
}

export function ostatniDymekOdpowiedzi(stan: StanRozmowy): Dymek | undefined {
  return stan.dymki[indeksOdpowiedziWToku(stan)];
}

function zamien(stan: StanRozmowy, indeks: number, dymek: Dymek): StanRozmowy {
  return { ...stan, dymki: stan.dymki.map((d, i) => (i === indeks ? dymek : d)) };
}

/**
 * Fragment odpowiedzi: dopisuje do dymku w toku (gdziekolwiek na liście) albo zakłada nowy na końcu.
 * Duplikaty (index < oczekiwany) są pomijane. Rdzeń prowadzi w rozmowie jedną turę naraz, więc dymek w toku jest jeden.
 */
export function zastosujFragment(stan: StanRozmowy, rozmowaId: string, index: number, tekst: string, czas: string): StanRozmowy {
  if (stan.rozmowaId !== rozmowaId) return stan;
  const i = indeksOdpowiedziWToku(stan);
  if (i >= 0) {
    const biezacy = stan.dymki[i]!;
    if (index < (biezacy.nastepnyFragment ?? 0)) return stan;
    return zamien(stan, i, { ...biezacy, tekst: biezacy.tekst + tekst, nastepnyFragment: index + 1 });
  }
  const nowy: Dymek = { id: `odp-${stan.dymki.length}-${index}`, rola: 'assistant', tekst, stan: 'strumien', czas, nastepnyFragment: index + 1 };
  return { ...stan, dymki: [...stan.dymki, nowy] };
}

/** Koniec odpowiedzi: zamyka dymek w toku (właściwy, nawet gdy za nim jest już wiadomość użytkownika). */
export function zakonczOdpowiedz(stan: StanRozmowy, rozmowaId: string, powod: 'complete' | 'interrupted' | 'failed', czas: string): StanRozmowy {
  if (stan.rozmowaId !== rozmowaId) return stan;
  const i = indeksOdpowiedziWToku(stan);
  if (i < 0) {
    if (powod === 'failed') {
      return { ...stan, dymki: [...stan.dymki, { id: `odp-${stan.dymki.length}-blad`, rola: 'assistant', tekst: '', stan: 'failed', czas }] };
    }
    return stan;
  }
  return zamien(stan, i, { ...stan.dymki[i]!, stan: powod });
}

export interface WiadomoscHistorii {
  messageId: string;
  /** Numer wiadomości w rdzeniu (rosnący; kursor `po` kolejnej strony historii). */
  seq?: number;
  role: string;
  text: string;
  status: string;
  createdAt: string;
}

export function zHistorii(rozmowaId: string, wiadomosci: WiadomoscHistorii[]): StanRozmowy {
  const dymki: Dymek[] = wiadomosci
    .filter((w) => w.role === 'user' || w.role === 'assistant')
    .map((w) => ({
      id: w.messageId,
      ...(typeof w.seq === 'number' ? { seq: w.seq } : {}),
      rola: w.role as RolaDymku,
      tekst: w.text,
      stan: (w.role === 'user' ? 'wyslano' : w.status === 'interrupted' || w.status === 'failed' ? w.status : 'complete') as StanDymku,
      czas: czasKrotki(w.createdAt),
    }));
  return { rozmowaId, dymki };
}

/** Odstępy ponawiania połączenia strumienia: 1 s, 2 s, 4 s … do 30 s. */
export function opoznieniePonowienMs(proba: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, proba));
}

/** Ile ostatnich wiadomości rozmowy trzymamy w stanie po pobraniu historii (limit bezpieczeństwa pamięci i czasu). */
export const MAKS_WIADOMOSCI_HISTORII = 2000;
/** Bezwzględny limit stron jednego pobrania (zabezpieczenie przed pętlą, gdyby rdzeń stale zgłaszał hasMore). */
export const MAKS_STRON_HISTORII = 100;

export interface StronaHistorii<W> {
  items: W[];
  hasMore: boolean;
}

/**
 * Pobiera historię rozmowy stronami (po = seq ostatniej wiadomości poprzedniej strony), dopóki rdzeń zgłasza `hasMore`.
 * W wyniku zostaje koniec rozmowy: co najwyżej `maks` ostatnich wiadomości. `hasMore: true` w wyniku znaczy, że pobieranie
 * przerwał limit stron albo brak numeru `seq` (wtedy koniec rozmowy nie jest pewny).
 */
export async function zbierzHistorie<W extends { seq?: number }>(
  pobierz: (po: number) => Promise<StronaHistorii<W>>,
  maks: number = MAKS_WIADOMOSCI_HISTORII,
): Promise<StronaHistorii<W>> {
  let wszystkie: W[] = [];
  let po = 0;
  for (let strona = 0; strona < MAKS_STRON_HISTORII; strona += 1) {
    const wynik = await pobierz(po);
    wszystkie = wszystkie.concat(wynik.items);
    if (wszystkie.length > maks) wszystkie = wszystkie.slice(wszystkie.length - maks);
    if (!wynik.hasMore) return { items: wszystkie, hasMore: false };
    const ostatni = wynik.items[wynik.items.length - 1]?.seq;
    if (typeof ostatni !== 'number' || ostatni <= po) return { items: wszystkie, hasMore: true };
    po = ostatni;
  }
  return { items: wszystkie, hasMore: true };
}
