// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Klient rdzenia aplikacji Windows: ten sam KlientRdzenia co w kliencie webowym, z rejestracją typu „windows”
// (rdzeń nadaje wtedy poziom „full”: sejf dostępów, autonomia, potwierdzenia krytyczne).
import type { DeviceRegistered } from '@danaco-too/contract';
import { BladRdzenia, KlientRdzenia, type Fetcher } from '../../../web/src/core/client.ts';
import { IDENTYFIKATOR_REJESTRACJI, naglowkiPodpisu } from './signature.ts';

export class KlientWindows extends KlientRdzenia {
  private readonly adresRdzenia: string;
  private readonly wykonawca: Fetcher;

  constructor(adresRdzenia: string, fetcher: Fetcher) {
    super(adresRdzenia, fetcher);
    this.adresRdzenia = adresRdzenia;
    this.wykonawca = fetcher;
  }

  override async zarejestruj(kod: string, nazwa: string, kluczPubliczny: string, prywatny: CryptoKey): Promise<DeviceRegistered> {
    const sciezka = '/api/devices/registration';
    const cialo = JSON.stringify({ pairingCode: kod, deviceName: nazwa, deviceType: 'windows', publicKey: kluczPubliczny });
    const podpis = await naglowkiPodpisu(prywatny, 'POST', sciezka, cialo, IDENTYFIKATOR_REJESTRACJI);
    let odpowiedz: Response;
    try {
      odpowiedz = await this.wykonawca(this.adresRdzenia + sciezka, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...podpis }, body: cialo, signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new BladRdzenia('E_OFFLINE', undefined, 0);
    }
    if (!odpowiedz.ok) {
      let kodBledu = `HTTP_${odpowiedz.status}`;
      let komunikat: string | undefined;
      try {
        const dane = (await odpowiedz.json()) as { code?: string; message?: string };
        if (dane.code) kodBledu = dane.code;
        if (dane.message) komunikat = dane.message;
      } catch { /* ciało nie jest JSON — zostaje komunikat ogólny */ }
      // Teksty błędów z TEKST.bledy (contracts/schemas/text-pl.json), jak w kliencie webowym.
      throw new BladRdzenia(kodBledu, komunikat, odpowiedz.status);
    }
    return (await odpowiedz.json()) as DeviceRegistered;
  }
}
