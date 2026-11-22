// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Wspólne dla okien: stan urządzenia i uruchomienie sesji WebSocket z podpisem z Rust.
import type { Envelope } from '@danaco-too/contract';
import { wywolaj } from './most';
import { RdzenApi } from './rdzen';
import { adresWs, SesjaWs, type StanPolaczenia } from './ws';
import { wykonajNarzedzie } from './wykonawca';

export interface StanUrzadzenia {
  sparowane: boolean;
  deviceId: string | null;
  coreUrl: string;
  ochronaKlucza: string;
  zgoda: string;
}

export const pobierzStan = (): Promise<StanUrzadzenia> => wywolaj<StanUrzadzenia>('stan_urzadzenia');

export function uruchomSesje(
  coreUrl: string,
  naZdarzenie: (e: Envelope) => void,
  naStan: (s: StanPolaczenia) => void,
): SesjaWs {
  const sesja = new SesjaWs({
    url: adresWs(coreUrl),
    podpisz: async (nonce) => {
      const [deviceId, signature] = await wywolaj<[string, string]>('rdzen_podpisz_wyzwanie', { nonce });
      return { deviceId, signature };
    },
    naZdarzenie,
    naStan,
    wykonajDzialanie: wykonajNarzedzie,
  });
  sesja.start();
  return sesja;
}

export const api = new RdzenApi();

export const ETYKIETY_STANU: Record<StanPolaczenia, string> = {
  niesparowane: 'Niesparowane',
  laczenie: 'Łączenie…',
  uwierzytelnianie: 'Uwierzytelnianie…',
  polaczono: 'Połączono',
  offline: 'Offline',
  odwolane: 'Urządzenie odwołane',
};
