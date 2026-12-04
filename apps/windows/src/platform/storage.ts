// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Magazyn tożsamości urządzenia w Menedżerze poświadczeń Windows (zamiast IndexedDB klienta webowego).
// Rust trzyma w jednym poświadczeniu klucz Ed25519 oraz deviceId, nazwę i poziom z parowania; do interfejsu wraca
// tylko klucz publiczny i dane opisowe.
import { invoke } from '@tauri-apps/api/core';
import type { Magazyn, Tozsamosc } from '../../../web/src/core/storage.ts';
import { UCHWYT_PRYWATNY, UCHWYT_PUBLICZNY } from './signature.ts';

interface TozsamoscPubliczna {
  kluczPubliczny: string;
  deviceId: string | null;
  nazwa: string | null;
  poziom: string | null;
  utworzono: string;
}

export class MagazynWindows implements Magazyn {
  async wczytaj(): Promise<Tozsamosc | null> {
    const t = await invoke<TozsamoscPubliczna | null>('tozsamosc_wczytaj');
    if (!t) return null;
    const wynik: Tozsamosc = { klucze: { prywatny: UCHWYT_PRYWATNY, publiczny: UCHWYT_PUBLICZNY }, kluczPubliczny: t.kluczPubliczny, utworzono: t.utworzono };
    if (t.deviceId) wynik.deviceId = t.deviceId;
    if (t.nazwa) wynik.nazwa = t.nazwa;
    if (t.poziom) wynik.poziom = t.poziom;
    return wynik;
  }

  async zapisz(tozsamosc: Tozsamosc): Promise<void> {
    await invoke('tozsamosc_zapisz', { deviceId: tozsamosc.deviceId ?? null, nazwa: tozsamosc.nazwa ?? null, poziom: tozsamosc.poziom ?? null });
  }

  /** Odłączenie na życzenie użytkownika: Rust żąda zgody Windows Hello (odmowa kończy się błędem i tożsamość zostaje). */
  async usun(): Promise<void> {
    await invoke('tozsamosc_usun');
  }

  /**
   * Usunięcie tożsamości odwołanej przez rdzeń (E_DEVICE_REVOKED): klucz jest już bezwartościowy, więc bez Windows Hello.
   * Klient webowy używa tej metody tylko po odwołaniu urządzenia; zwykłe odłączenie zawsze idzie przez `usun`.
   */
  async uniewaznij(): Promise<void> {
    await invoke('tozsamosc_uniewaznij');
  }
}
