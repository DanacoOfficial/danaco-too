// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/core/storage.ts
// Responsibility:   Implements storage.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Trwały magazyn tożsamości urządzenia w IndexedDB. CryptoKey (niewyeksportowywalny) zapisuje się przez klonowanie strukturalne.
import type { KeyPair } from './signature.ts';

export interface Identity {
  keys: KeyPair;
  publicKey: string;
  deviceId?: string;
  name?: string;
  level?: string;
  createdAt: string;
}

export interface Store {
  load(): Promise<Identity | null>;
  save(identity: Identity): Promise<void>;
  remove(): Promise<void>;
}

const DATABASE_NAME = 'danaco-too';
// Wersja 2 bazy przenosi tożsamość zapisaną przez wersję 0.1.4 (magazyn `tozsamosc`, klucz `biezaca`).
const DATABASE_VERSION = 2;
const STORE_NAME = 'identity';
const KEY = 'current';
const LEGACY_STORE_NAME = 'tozsamosc';
const LEGACY_KEY = 'biezaca';

/** Funkcja zamienia zapis tożsamości wersji 0.1.4 (pola polskie) na bieżący kształt; zapis bez pary kluczy zwraca null. */
export function identityFromLegacy(record: unknown): Identity | null {
  if (!record || typeof record !== 'object') return null;
  const r = record as Record<string, unknown>;
  const pair = (r.keys ?? r.klucze) as Record<string, unknown> | undefined;
  const privateKey = pair?.privateKey ?? pair?.prywatny;
  const publicKey = pair?.publicKey ?? pair?.publiczny;
  const publicText = r.publicKey ?? r.kluczPubliczny;
  if (!privateKey || !publicKey || typeof publicText !== 'string') return null;
  const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
  return {
    keys: { privateKey: privateKey as CryptoKey, publicKey: publicKey as CryptoKey },
    publicKey: publicText,
    deviceId: text(r.deviceId),
    name: text(r.name ?? r.nazwa),
    level: text(r.level ?? r.poziom),
    createdAt: text(r.createdAt ?? r.utworzono) ?? new Date().toISOString(),
  };
}

function upgrade(base: IDBDatabase, transaction: IDBTransaction): void {
  const current = base.objectStoreNames.contains(STORE_NAME) ? transaction.objectStore(STORE_NAME) : base.createObjectStore(STORE_NAME);
  if (!base.objectStoreNames.contains(LEGACY_STORE_NAME)) return;
  const legacy = transaction.objectStore(LEGACY_STORE_NAME);
  const read = legacy.get(LEGACY_KEY);
  read.onsuccess = () => {
    const migrated = identityFromLegacy(read.result);
    const existing = current.get(KEY);
    existing.onsuccess = () => {
      if (migrated && existing.result === undefined) current.put(migrated, KEY);
      base.deleteObjectStore(LEGACY_STORE_NAME);
    };
  };
}

function isOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const task = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    task.onupgradeneeded = () => {
      if (task.transaction) upgrade(task.result, task.transaction);
    };
    task.onsuccess = () => resolve(task.result);
    task.onerror = () => reject(task.error ?? new Error('Nie można otworzyć IndexedDB'));
  });
}

async function inTransaction<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const base = await isOpen();
  try {
    return await new Promise<T>((resolve, reject) => {
      const task = work(base.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
      task.onsuccess = () => resolve(task.result);
      task.onerror = () => reject(task.error ?? new Error('Błąd IndexedDB'));
    });
  } finally {
    base.close();
  }
}

export class IndexedDbStore implements Store {
  async load(): Promise<Identity | null> {
    return ((await inTransaction('readonly', (s) => s.get(KEY))) as Identity | undefined) ?? null;
  }
  async save(identity: Identity): Promise<void> {
    await inTransaction('readwrite', (s) => s.put(identity, KEY));
  }
  async remove(): Promise<void> {
    await inTransaction('readwrite', (s) => s.delete(KEY));
  }
}

/** Klasa jest magazynem w pamięci, przeznaczonym do testów jednostkowych. */
export class MemoryStore implements Store {
  private value: Identity | null = null;
  async load(): Promise<Identity | null> {
    return this.value;
  }
  async save(identity: Identity): Promise<void> {
    this.value = identity;
  }
  async remove(): Promise<void> {
    this.value = null;
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
