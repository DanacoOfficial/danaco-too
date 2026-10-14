// Klient rdzenia aplikacji Windows: ten sam KlientRdzenia co w kliencie webowym, z rejestracją typu „windows”
// (rdzeń nadaje wtedy poziom „full”: sejf dostępów, autonomia, potwierdzenia krytyczne).
import type { DeviceRegistered } from '@danaco-too/contract';
import { BladRdzenia, KlientRdzenia, type Fetcher } from '../../../web/src/core/klient.ts';
import { IDENTYFIKATOR_REJESTRACJI, naglowkiPodpisu } from './podpis.ts';

const KOMUNIKATY_PAROWANIA: Record<string, string> = {
  E_PAIRING_CODE_INVALID: 'Kod jest nieprawidłowy albo został już użyty.',
  E_PAIRING_CODE_EXPIRED: 'Kod wygasł (ważność 10 minut). Poproś o nowy.',
  E_RATE_LIMITED: 'Zbyt wiele prób. Spróbuj ponownie za chwilę.',
  E_CONFLICT: 'Ten klucz urządzenia jest już zarejestrowany.',
};

export class KlientWindows extends KlientRdzenia {
  private readonly adresRdzenia: string;
  private readonly wykonawca: Fetcher;

  constructor(adresRdzenia: string, fetcher: Fetcher) {
    super(adresRdzenia, fetcher);
    this.adresRdzenia = adresRdzenia;
    this.wykonawca = fetcher;
  }

  override async zarejestruj(kod: string, nazwa: string, kluczPubliczny: string, prywatny: CryptoKey): Promise<DeviceRegistered> {
    const sciezka = '/api/urzadzenia/rejestracja';
    const cialo = JSON.stringify({ pairingCode: kod, deviceName: nazwa, deviceType: 'windows', publicKey: kluczPubliczny });
    const podpis = await naglowkiPodpisu(prywatny, 'POST', sciezka, cialo, IDENTYFIKATOR_REJESTRACJI);
    let odpowiedz: Response;
    try {
      odpowiedz = await this.wykonawca(this.adresRdzenia + sciezka, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...podpis }, body: cialo, signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new BladRdzenia('E_OFFLINE', 'Brak połączenia z rdzeniem.', 0);
    }
    if (!odpowiedz.ok) {
      let kodBledu = `HTTP_${odpowiedz.status}`;
      let komunikat = `Rdzeń odpowiedział błędem ${odpowiedz.status}.`;
      try {
        const dane = (await odpowiedz.json()) as { code?: string; message?: string };
        if (dane.code) kodBledu = dane.code;
        if (dane.message) komunikat = dane.message;
      } catch { /* ciało nie jest JSON */ }
      throw new BladRdzenia(kodBledu, KOMUNIKATY_PAROWANIA[kodBledu] ?? komunikat, odpowiedz.status);
    }
    return (await odpowiedz.json()) as DeviceRegistered;
  }
}
