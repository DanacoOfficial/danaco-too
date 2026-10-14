// Komunikaty błędów dla użytkownika: co się stało (tytuł) i co zrobić (opis); szczegóły techniczne osobno.
import { TEKST } from './pl.ts';

export interface OpisBledu {
  tytul: string;
  opis: string;
  szczegoly?: string;
}

export interface Komunikat {
  tytul: string;
  opis: string;
}

type KodBledu = keyof typeof TEKST.bledy.kody;

/** Kody, dla których komunikat serwera jest konkretny (np. „Takie zadanie już czeka w kolejce.”) i lepszy od ogólnego. */
const KODY_Z_KOMUNIKATEM_SERWERA = new Set(['E_BAD_REQUEST', 'E_CONFLICT', 'E_NOT_FOUND']);

/** Komunikat dla kodu błędu kontraktu; dla kodów spoza kontraktu (np. HTTP_502) — komunikat ogólny. */
export function komunikatKodu(kod: string): Komunikat {
  return (TEKST.bledy.kody as Record<string, Komunikat>)[kod] ?? TEKST.bledy.domyslny;
}

/** Tytuł błędu do pokazania użytkownikowi: komunikat serwera tylko dla kodów, w których jest konkretny. */
export function tytulBledu(kod: string, komunikatSerwera: string | undefined): string {
  if (komunikatSerwera && KODY_Z_KOMUNIKATEM_SERWERA.has(kod)) return komunikatSerwera;
  return komunikatKodu(kod as KodBledu).tytul;
}

interface BladZKodem {
  kod: string;
  message: string;
  opis: string;
  szczegoly: string;
}

function maKod(blad: unknown): blad is BladZKodem {
  return blad instanceof Error && typeof (blad as Partial<BladZKodem>).kod === 'string' && typeof (blad as Partial<BladZKodem>).opis === 'string';
}

/** Opis dowolnego błędu: błąd serwera według kodu, inny wyjątek — komunikat domyślny ekranu z treścią wyjątku w szczegółach. */
export function opisBledu(blad: unknown, domyslny: Komunikat | string): OpisBledu {
  const baza: Komunikat = typeof domyslny === 'string' ? { tytul: domyslny, opis: TEKST.bledy.domyslny.opis } : domyslny;
  if (maKod(blad)) return { tytul: blad.message, opis: blad.opis, szczegoly: blad.szczegoly };
  if (blad instanceof Error && blad.message) return { ...baza, szczegoly: blad.message };
  return { ...baza };
}
