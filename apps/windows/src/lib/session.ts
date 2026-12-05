// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/lib/session.ts
// Responsibility:   Implements session.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Wspólne dla okien: stan urządzenia i uruchomienie sesji WebSocket z podpisem z Rust.
import type { Envelope } from '@danaco-too/contract';
import { call } from './bridge';
import { CoreApi } from './core';
import { wsAddress, WsSession, type ConnectionState } from './ws';
import { executeTool } from './executor';

export interface DeviceState {
  paired: boolean;
  deviceId: string | null;
  coreUrl: string;
  keyProtection: string;
  consent: string;
}

export const fetchState = (): Promise<DeviceState> => call<DeviceState>('device_status');

export function startSession(
  coreUrl: string,
  onEvent: (e: Envelope) => void,
  onState: (s: ConnectionState) => void,
): WsSession {
  const session = new WsSession({
    url: wsAddress(coreUrl),
    sign: async (nonce) => {
      const [deviceId, signature] = await call<[string, string]>('core_sign_challenge', { nonce });
      return { deviceId, signature };
    },
    onEvent,
    onState,
    executeAction: executeTool,
  });
  session.start();
  return session;
}

export const api = new CoreApi();

export const STATE_LABELS: Record<ConnectionState, string> = {
  unpaired: 'Niesparowane',
  connecting: 'Łączenie…',
  authenticating: 'Uwierzytelnianie…',
  connected: 'Połączono',
  offline: 'Offline',
  revoked: 'Urządzenie odwołane',
};

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
