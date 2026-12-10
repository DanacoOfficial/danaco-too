// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/action-result.test.ts
// Responsibility:   Implements action-result.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Round-trip narzędzi urządzeń (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”): wynik device.action rozszerzenie odsyła trasą HTTP POST /api/devices/action-result
// (kanał SSE, bez WebSocketu z klienta do rdzenia). Sprawdzamy, że wynik trafia na właściwą trasę z poprawnym actionId i podpisem,
// oraz że błąd wykonania narzędzia jedzie jako {ok:false,error} — przez prawdziwy sterownik, następnie wykonawca, następnie klient HTTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Envelope } from '@danaco-too/contract';
import { generatePair } from '../../../web/src/core/signature.ts';
import { resetOffset } from '../../../web/src/core/time.ts';
import { CoreClient, type Fetcher } from '../../../web/src/core/client.ts';
import { ConversationController, type ActionExecutor, type ControllerEvents } from '../../src/lib/conversation.ts';
import type { AdapterBrowser } from '../../src/lib/executor.ts';

(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: { local: { get: async () => ({}), set: async () => undefined, remove: async () => undefined } },
};

const immediately = (): Promise<void> => new Promise((r) => setImmediate(r));

async function waitFor(condition: () => boolean, description: string): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (condition()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`Nie doczekano warunku: ${description}`);
}

interface CapturedRequest {
  address: string;
  method: string;
  body: unknown;
  headers: Record<string, string>;
}

/** Klient HTTP rdzenia z przechwytywaniem żądań: odpowiada 200 {} jak trasa device.result (response Empty). */
async function httpClient(): Promise<{ client: CoreClient; tasks: CapturedRequest[] }> {
  resetOffset();
  const pair = await generatePair();
  const tasks: CapturedRequest[] = [];
  const fetcher: Fetcher = async (address, options) => {
    const headers = (options?.headers ?? {}) as Record<string, string>;
    tasks.push({
      address, method: options?.method ?? 'GET', headers,
      body: typeof options?.body === 'string' ? JSON.parse(options.body) : undefined,
    });
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) } as unknown as Response;
  };
  const client = new CoreClient('https://core.test', fetcher);
  client.setIdentity({ deviceId: 'dev-1', privateKey: pair.privateKey });
  return { client, tasks };
}

function adapterStub(override: Partial<AdapterBrowser> = {}): AdapterBrowser {
  return {
    navigate: async () => undefined,
    newTab: async () => ({ tabId: 1 }),
    click: async () => true,
    fill: async (p) => p.length,
    read: async () => ({ title: 'T', address: 'https://x.pl/', content: 'text' }),
    ...override,
  };
}

async function buildController(executor: ActionExecutor): Promise<ConversationController> {
  const pair = await generatePair();
  const client = { stream: async () => undefined } as never;
  const events: ControllerEvents = { change: () => undefined, error: () => undefined, loggedOut: () => undefined };
  const identity = { keys: { privateKey: pair.privateKey, publicKey: pair.publicKey }, publicKey: '', deviceId: 'dev-1', createdAt: 't' };
  return new ConversationController(client, identity, events, undefined, executor);
}

function handle(controller: ConversationController, k: Envelope): void {
  (controller as unknown as { handle(k: Envelope): void }).handle(k);
}

function envelope(kind: string, payload: Record<string, unknown>): Envelope {
  return { type: kind, id: 'k', sessionId: 'system', payload: payload, status: 'ok', timestamp: new Date().toISOString() } as Envelope;
}

test('wyslijWynikDzialania POST-uje DeviceActionResult na /api/devices/action-result z actionId i podpisem', async () => {
  const { client, tasks } = await httpClient();
  await client.sendActionResult({ actionId: 'akt-7', ok: true, result: { ok: true } });
  assert.equal(tasks.length, 1);
  const z = tasks[0]!;
  assert.equal(z.method, 'POST');
  assert.equal(z.address, 'https://core.test/api/devices/action-result');
  assert.deepEqual(z.body, { actionId: 'akt-7', ok: true, result: { ok: true } });
  assert.equal(z.headers['X-Too-Device'], 'dev-1');
  assert.ok(z.headers['X-Too-Signature'], 'żądanie podpisane kluczem urządzenia');
});

test('device.action → wynik trafia trasą HTTP z actionId z koperty (round-trip przez sterownik)', async () => {
  const { client, tasks } = await httpClient();
  const executor: ActionExecutor = { adapter: adapterStub(), send: async (w) => { await client.sendActionResult(w); } };
  const controller = await buildController(executor);
  handle(controller, envelope('device.action', { actionId: 'akt-8', tool: 'browser.navigate', args: { url: 'https://docs.example/' } }));
  await waitFor(() => tasks.length === 1, 'odesłany wynik na trasę HTTP');
  const z = tasks[0]!;
  assert.equal(z.address, 'https://core.test/api/devices/action-result');
  assert.deepEqual(z.body, { actionId: 'akt-8', ok: true, result: { ok: true } });
});

test('device.action: błąd wykonania narzędzia jedzie na trasę jako {ok:false,error}', async () => {
  const { client, tasks } = await httpClient();
  const adapter = adapterStub({ navigate: async () => { throw new Error('karta zamknięta'); } });
  const executor: ActionExecutor = { adapter, send: async (w) => { await client.sendActionResult(w); } };
  const controller = await buildController(executor);
  handle(controller, envelope('device.action', { actionId: 'akt-9', tool: 'browser.navigate', args: { url: 'https://x.pl/' } }));
  await waitFor(() => tasks.length === 1, 'odesłany wynik błędu na trasę HTTP');
  assert.deepEqual(tasks[0]!.body, { actionId: 'akt-9', ok: false, error: 'karta zamknięta' });
});

test('wyslijWynikDzialania bez tożsamości rzuca (koperta nie wychodzi bez podpisu)', async () => {
  const client = new CoreClient('https://core.test', (async () => { throw new Error('nie powinno wyjść'); }) as Fetcher);
  await assert.rejects(() => client.sendActionResult({ actionId: 'akt-0', ok: true }));
  await immediately();
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
