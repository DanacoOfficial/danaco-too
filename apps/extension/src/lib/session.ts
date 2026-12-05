// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/session.ts
// Responsibility:   Implements session.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Tożsamość urządzenia i klient rdzenia — ten sam kod co klient webowy (apps/web/src/core): podpisy Ed25519, trasy /api, kanał /ws.
import { CoreClient } from '../../../web/src/core/client.ts';
import { IndexedDbStore, type Store, type Identity } from '../../../web/src/core/storage.ts';
import { generatePair, publicKeyBase64, handlesEd25519 } from '../../../web/src/core/signature.ts';
import { PENDING_KEY } from './pending.ts';
import { VOICE_START_KEY, VOICE_CONSENT_KEY } from './signals.ts';
import { CORE } from './environment.ts';

export { CoreError, CoreClient } from '../../../web/src/core/client.ts';
export type { Identity } from '../../../web/src/core/storage.ts';

export function createClient(core: string = CORE): CoreClient {
  return new CoreClient(core);
}

export const store: Store = new IndexedDbStore();

export async function loadIdentity(): Promise<Identity | null> {
  try {
    const t = await store.load();
    return t?.deviceId ? t : null;
  } catch {
    return null;
  }
}

export function setIdentity(client: CoreClient, t: Identity): void {
  client.setIdentity({ deviceId: t.deviceId!, privateKey: t.keys.privateKey });
}

/** Logowanie = sparowanie tej przeglądarki kodem jednorazowym (klucz Ed25519 niewyeksportowywalny, w IndexedDB rozszerzenia). */
export async function login(client: CoreClient, code: string, name: string): Promise<Identity> {
  if (!handlesEd25519()) throw new Error('Ta przeglądarka nie obsługuje podpisów Ed25519 (wymagany Chrome 137+ albo Firefox 140+).');
  let t = await store.load().catch(() => null);
  if (!t) {
    const keys = await generatePair();
    t = { keys, publicKey: await publicKeyBase64(keys.publicKey), createdAt: new Date().toISOString() };
    await store.save(t);
  }
  const result = await client.register(code.replace(/[\s-]/g, '').toUpperCase(), name, t.publicKey, t.keys.privateKey);
  t = { ...t, deviceId: result.deviceId, name, level: result.level };
  await store.save(t);
  setIdentity(client, t);
  return t;
}

export async function logout(): Promise<void> {
  await store.remove().catch(() => undefined);
  await chrome.storage.local.remove('too-conversation').catch(() => undefined);
  // storage.session: osierocone zlecenie „zapytaj o stronę” i sygnały głosu nie mogą przejść do następnej sesji/logowania.
  await chrome.storage.session.remove([PENDING_KEY, VOICE_START_KEY, VOICE_CONSENT_KEY]).catch(() => undefined);
}

export function suggestedName(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : 'Przeglądarka';
  const system = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `Rozszerzenie · ${browser}${system ? ` · ${system}` : ''}`;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
