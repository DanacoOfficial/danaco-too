// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/platform/client.ts
// Responsibility:   Implements client.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Klient rdzenia aplikacji Windows: ten sam CoreClient co w kliencie webowym, z rejestracją typu „windows”
// (rdzeń nadaje wtedy poziom „full”: magazyn poświadczeń dostępów, autonomia, potwierdzenia krytyczne).
import type { DeviceRegistered } from '@danaco-too/contract';
import { CoreError, CoreClient, type Fetcher } from '../../../web/src/core/client.ts';
import { REGISTRATION_IDENTIFIER, signatureHeaders } from './signature.ts';

export class WindowsClient extends CoreClient {
  private readonly coreAddress: string;
  private readonly transport: Fetcher;

  constructor(coreAddress: string, fetcher: Fetcher) {
    super(coreAddress, fetcher);
    this.coreAddress = coreAddress;
    this.transport = fetcher;
  }

  override async register(code: string, name: string, publicKey: string, privateKey: CryptoKey): Promise<DeviceRegistered> {
    const path = '/api/devices/registration';
    const body = JSON.stringify({ pairingCode: code, deviceName: name, deviceType: 'windows', publicKey: publicKey });
    const signature = await signatureHeaders(privateKey, 'POST', path, body, REGISTRATION_IDENTIFIER);
    let answer: Response;
    try {
      answer = await this.transport(this.coreAddress + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...signature }, body: body, signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new CoreError('E_OFFLINE', undefined, 0);
    }
    if (!answer.ok) {
      let errorCode = `HTTP_${answer.status}`;
      let message: string | undefined;
      try {
        const data = (await answer.json()) as { code?: string; message?: string };
        if (data.code) errorCode = data.code;
        if (data.message) message = data.message;
      } catch { /* Ciało odpowiedzi nie jest JSON, więc zostaje komunikat ogólny. */ }
      // Teksty błędów pochodzą z TEXT.errors (contracts/schemas/text-pl.json), jak w kliencie webowym.
      throw new CoreError(errorCode, message, answer.status);
    }
    return (await answer.json()) as DeviceRegistered;
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
