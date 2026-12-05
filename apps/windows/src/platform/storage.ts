// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/platform/storage.ts
// Responsibility:   Implements storage.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Magazyn tożsamości urządzenia w Menedżerze poświadczeń Windows (zamiast IndexedDB klienta webowego).
// Rust trzyma w jednym poświadczeniu klucz Ed25519 oraz deviceId, nazwę i poziom z parowania; do interfejsu wraca
// tylko klucz publiczny i dane opisowe.
import { invoke } from '@tauri-apps/api/core';
import type { Store, Identity } from '../../../web/src/core/storage.ts';
import { PRIVATE_HANDLE, PUBLIC_HANDLE } from './signature.ts';

interface PublicIdentity {
  publicKey: string;
  deviceId: string | null;
  name: string | null;
  level: string | null;
  createdAt: string;
}

export class WindowsStore implements Store {
  async load(): Promise<Identity | null> {
    const t = await invoke<PublicIdentity | null>('identity_load');
    if (!t) return null;
    const result: Identity = { keys: { privateKey: PRIVATE_HANDLE, publicKey: PUBLIC_HANDLE }, publicKey: t.publicKey, createdAt: t.createdAt };
    if (t.deviceId) result.deviceId = t.deviceId;
    if (t.name) result.name = t.name;
    if (t.level) result.level = t.level;
    return result;
  }

  async save(identity: Identity): Promise<void> {
    await invoke('identity_save', { deviceId: identity.deviceId ?? null, name: identity.name ?? null, level: identity.level ?? null });
  }

  /** Odłączenie na życzenie użytkownika: Rust żąda zgody Windows Hello (odmowa kończy się błędem i tożsamość zostaje). */
  async remove(): Promise<void> {
    await invoke('identity_remove');
  }

  /**
   * Usunięcie tożsamości odwołanej przez rdzeń (E_DEVICE_REVOKED): klucz jest już bezwartościowy, więc bez Windows Hello.
   * Klient webowy używa tej metody tylko po odwołaniu urządzenia; zwykłe odłączenie zawsze idzie przez `remove`.
   */
  async invalidate(): Promise<void> {
    await invoke('identity_invalidate');
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
