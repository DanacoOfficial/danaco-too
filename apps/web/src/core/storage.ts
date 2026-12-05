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
const STORE_NAME = 'identity';
const KEY = 'current';

function isOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const task = indexedDB.open(DATABASE_NAME, 1);
    task.onupgradeneeded = () => task.result.createObjectStore(STORE_NAME);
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
