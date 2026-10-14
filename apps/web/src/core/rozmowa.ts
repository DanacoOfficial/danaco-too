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

export function ostatniDymekOdpowiedzi(stan: StanRozmowy): Dymek | undefined {
  const ostatni = stan.dymki[stan.dymki.length - 1];
  return ostatni && ostatni.rola === 'assistant' && ostatni.stan === 'strumien' ? ostatni : undefined;
}

/** Fragment odpowiedzi: dopisuje do dymku w toku albo zakłada nowy. Duplikaty (index < oczekiwany) są pomijane. */
export function zastosujFragment(stan: StanRozmowy, rozmowaId: string, index: number, tekst: string, czas: string): StanRozmowy {
  if (stan.rozmowaId !== rozmowaId) return stan;
  const biezacy = ostatniDymekOdpowiedzi(stan);
  if (biezacy) {
    if (index < (biezacy.nastepnyFragment ?? 0)) return stan;
    const nowy: Dymek = { ...biezacy, tekst: biezacy.tekst + tekst, nastepnyFragment: index + 1 };
    return { ...stan, dymki: [...stan.dymki.slice(0, -1), nowy] };
  }
  const nowy: Dymek = { id: `odp-${stan.dymki.length}-${index}`, rola: 'assistant', tekst, stan: 'strumien', czas, nastepnyFragment: index + 1 };
  return { ...stan, dymki: [...stan.dymki, nowy] };
}

export function zakonczOdpowiedz(stan: StanRozmowy, rozmowaId: string, powod: 'complete' | 'interrupted' | 'failed', czas: string): StanRozmowy {
  if (stan.rozmowaId !== rozmowaId) return stan;
  const biezacy = ostatniDymekOdpowiedzi(stan);
  if (!biezacy) {
    if (powod === 'failed') {
      return { ...stan, dymki: [...stan.dymki, { id: `odp-${stan.dymki.length}-blad`, rola: 'assistant', tekst: '', stan: 'failed', czas }] };
    }
    return stan;
  }
  return { ...stan, dymki: [...stan.dymki.slice(0, -1), { ...biezacy, stan: powod }] };
}

export interface WiadomoscHistorii {
  messageId: string;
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
