/**
 * Klucz urządzenia (ADR-12, PC1 §4.3).
 *
 * Para Ed25519 powstaje przy parowaniu; klucz prywatny (PKCS#8) jest od razu szyfrowany AES-GCM kluczem
 * opakowującym, który jest NIEWYEKSPORTOWYWALNY i leży w IndexedDB (CryptoKey nie opuszcza przeglądarki).
 * Do `chrome.storage.local` trafia tylko szyfrogram. Do podpisów klucz jest wczytywany jako niewyeksportowywalny.
 */
import { fromBase64, toBase64 } from './bytes.ts';
import { cryptoKeySigner, type Signer } from './signing.ts';

/** Magazyn klucza opakowującego (IndexedDB w przeglądarce, pamięć w testach). */
export interface WrapKeyStore {
  get(): Promise<CryptoKey | undefined>;
  put(key: CryptoKey): Promise<void>;
  clear(): Promise<void>;
}

/** Magazyn stanu (chrome.storage.local w przeglądarce). */
export interface StateStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface SealedKey { iv: string; data: string }

export interface DeviceRecord {
  deviceId: string;
  level: string;
  name: string;
  coreOrigin: string;
  publicKey: string;
  sealed: SealedKey;
  pairedAt: string;
}

export const DEVICE_STATE_KEY = 'device';

export async function getOrCreateWrapKey(store: WrapKeyStore): Promise<CryptoKey> {
  const existing = await store.get();
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await store.put(key);
  return key;
}

export interface NewDeviceKey { publicKey: string; sealed: SealedKey }

export async function createDeviceKey(wrapStore: WrapKeyStore): Promise<NewDeviceKey> {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const publicKey = toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const wrapKey = await getOrCreateWrapKey(wrapStore);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, pkcs8));
  pkcs8.fill(0);
  return { publicKey, sealed: { iv: toBase64(iv), data: toBase64(data) } };
}

export async function loadSigner(wrapStore: WrapKeyStore, sealed: SealedKey): Promise<Signer> {
  const wrapKey = await wrapStore.get();
  if (!wrapKey) throw new Error('Brak klucza opakowującego — sparuj urządzenie ponownie.');
  const pkcs8 = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(sealed.iv) }, wrapKey, fromBase64(sealed.data)),
  );
  try {
    const key = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
    return cryptoKeySigner(key);
  } finally {
    pkcs8.fill(0);
  }
}

export async function forgetDevice(state: StateStore, wrapStore: WrapKeyStore): Promise<void> {
  await state.remove(DEVICE_STATE_KEY);
  await wrapStore.clear();
}

// --- implementacje przeglądarkowe -------------------------------------------------------------------------------

const DB_NAME = 'danaco-too-vault';
const STORE_NAME = 'keys';
const WRAP_ID = 'wrap';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export const indexedDbWrapStore: WrapKeyStore = {
  get: () => withStore<CryptoKey | undefined>('readonly', (s) => s.get(WRAP_ID)),
  put: async (key) => { await withStore('readwrite', (s) => s.put(key, WRAP_ID)); },
  clear: async () => { await withStore('readwrite', (s) => s.delete(WRAP_ID)); },
};

export const chromeLocalState: StateStore = {
  async get<T>(key: string) {
    const out = await chrome.storage.local.get(key);
    return out[key] as T | undefined;
  },
  set: (key, value) => chrome.storage.local.set({ [key]: value }),
  remove: (key) => chrome.storage.local.remove(key),
};

/** Magazyny w pamięci — do testów jednostkowych. */
export function memoryWrapStore(): WrapKeyStore {
  let key: CryptoKey | undefined;
  return { get: async () => key, put: async (k) => { key = k; }, clear: async () => { key = undefined; } };
}

export function memoryState(): StateStore {
  const m = new Map<string, unknown>();
  return {
    get: async <T>(k: string) => m.get(k) as T | undefined,
    set: async (k, v) => { m.set(k, structuredClone(v)); },
    remove: async (k) => { m.delete(k); },
  };
}
