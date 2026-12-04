// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Trwały magazyn tożsamości urządzenia w IndexedDB. CryptoKey (niewyeksportowywalny) zapisuje się przez klonowanie strukturalne.
import type { ParaKluczy } from './signature.ts';

export interface Tozsamosc {
  klucze: ParaKluczy;
  kluczPubliczny: string;
  deviceId?: string;
  nazwa?: string;
  poziom?: string;
  utworzono: string;
}

export interface Magazyn {
  wczytaj(): Promise<Tozsamosc | null>;
  zapisz(tozsamosc: Tozsamosc): Promise<void>;
  usun(): Promise<void>;
}

const NAZWA_BAZY = 'danaco-too';
const NAZWA_SKLEPU = 'tozsamosc';
const KLUCZ = 'biezaca';

function otworz(): Promise<IDBDatabase> {
  return new Promise((rozwiaz, odrzuc) => {
    const zadanie = indexedDB.open(NAZWA_BAZY, 1);
    zadanie.onupgradeneeded = () => zadanie.result.createObjectStore(NAZWA_SKLEPU);
    zadanie.onsuccess = () => rozwiaz(zadanie.result);
    zadanie.onerror = () => odrzuc(zadanie.error ?? new Error('Nie można otworzyć IndexedDB'));
  });
}

async function wTransakcji<T>(tryb: IDBTransactionMode, praca: (sklep: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const baza = await otworz();
  try {
    return await new Promise<T>((rozwiaz, odrzuc) => {
      const zadanie = praca(baza.transaction(NAZWA_SKLEPU, tryb).objectStore(NAZWA_SKLEPU));
      zadanie.onsuccess = () => rozwiaz(zadanie.result);
      zadanie.onerror = () => odrzuc(zadanie.error ?? new Error('Błąd IndexedDB'));
    });
  } finally {
    baza.close();
  }
}

export class MagazynIndexedDb implements Magazyn {
  async wczytaj(): Promise<Tozsamosc | null> {
    return ((await wTransakcji('readonly', (s) => s.get(KLUCZ))) as Tozsamosc | undefined) ?? null;
  }
  async zapisz(tozsamosc: Tozsamosc): Promise<void> {
    await wTransakcji('readwrite', (s) => s.put(tozsamosc, KLUCZ));
  }
  async usun(): Promise<void> {
    await wTransakcji('readwrite', (s) => s.delete(KLUCZ));
  }
}

/** Magazyn w pamięci — do testów jednostkowych. */
export class MagazynPamieciowy implements Magazyn {
  private wartosc: Tozsamosc | null = null;
  async wczytaj(): Promise<Tozsamosc | null> {
    return this.wartosc;
  }
  async zapisz(tozsamosc: Tozsamosc): Promise<void> {
    this.wartosc = tozsamosc;
  }
  async usun(): Promise<void> {
    this.wartosc = null;
  }
}
