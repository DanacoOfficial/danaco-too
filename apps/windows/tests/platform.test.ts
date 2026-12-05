// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/tests/platform.test.ts
// Responsibility:   Implements platform.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { command: string; args?: Record<string, unknown> }[] = [];
let identity: Record<string, unknown> | null = null;

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args });
    if (command === 'sign_text') return `podpis(${String(args?.['text']).split('\n')[0]})`;
    if (command === 'key_create') return 'KEY-PUBLIC';
    if (command === 'sign_confirmation') return { method: 'biometric', signedAt: 5, signature: 'podpis(DANACO-TOO-CONFIRM-V1)' };
    if (command === 'identity_load') return identity;
    return null;
  },
}));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }));

const { signatureHeaders, generatePair, publicKeyBase64, composeConfirmation, challengeText, PRIVATE_HANDLE, NATIVE_CONFIRMATION } = await import('../src/platform/signature.ts');
const { WindowsStore } = await import('../src/platform/storage.ts');
const { coreWsAddress } = await import('../src/platform/native.ts');

beforeEach(() => {
  calls.length = 0;
  identity = null;
});

describe('podpis przez Menedżer poświadczeń', () => {
  it('nagłówki żądania podpisuje Rust tekstem protokołu DANACO-TOO-V1', async () => {
    const n = await signatureHeaders(PRIVATE_HANDLE, 'post', '/api/conversations', '{}', 'dev-1', 1700000000, 'n'.repeat(32));
    expect(n['X-Too-Device']).toBe('dev-1');
    expect(n['X-Too-Signature']).toBe('podpis(DANACO-TOO-V1)');
    const text = String(calls.find((w) => w.command === 'sign_text')?.args?.['text']);
    const lines = text.split('\n');
    expect(lines).toHaveLength(7);
    expect(lines[1]).toBe('POST');
    expect(lines[3]).toBe('44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a');
  });

  it('rejestracja nie wysyła X-Too-Device', async () => {
    const n = await signatureHeaders(PRIVATE_HANDLE, 'POST', '/api/devices/registration', '{}', 'register');
    expect(n['X-Too-Device']).toBeUndefined();
  });

  it('klucz tworzy Rust, a interfejs dostaje tylko uchwyty', async () => {
    const pair = await generatePair();
    expect(calls.map((w) => w.command)).toEqual(['key_create']);
    expect(pair.privateKey.type).toBe('private');
    expect(await publicKeyBase64(pair.publicKey)).toBe('KEY-PUBLIC');
  });

  it('potwierdzenie działania krytycznego składa Rust po zgodzie Hello, nie sign_text', async () => {
    const p = await composeConfirmation(PRIVATE_HANDLE, 'dev-1', 'access.add', { b: 1, a: 2 }, 'device_password', 5);
    expect(p).toEqual({ method: 'biometric', signedAt: 5, signature: 'podpis(DANACO-TOO-CONFIRM-V1)' });
    // Do Rust idą tylko działanie i ciało; skrót, metodę, czas i deviceId wyznacza warstwa natywna.
    expect(calls).toEqual([{ command: 'sign_confirmation', args: { action: 'access.add', body: { b: 1, a: 2 } } }]);
    expect(NATIVE_CONFIRMATION).toBe(true);
  });

  it('wyzwanie WS pochodzi z klienta webowego', () => {
    expect(challengeText('abc', 'dev-1')).toBe('DANACO-TOO-WS-V1\nabc\ndev-1');
  });
});

describe('magazyn tożsamości', () => {
  it('brak poświadczenia = brak tożsamości (ekran logowania)', async () => {
    expect(await new WindowsStore().load()).toBeNull();
  });

  it('odłączenie idzie przez zgodę Hello (remove), a unieważnienie po odwołaniu osobnym poleceniem', async () => {
    const m = new WindowsStore();
    await m.remove();
    await m.invalidate();
    expect(calls.map((w) => w.command)).toEqual(['identity_remove', 'identity_invalidate']);
  });

  it('mapuje tożsamość z Rust i zapisuje wynik parowania', async () => {
    identity = { publicKey: 'K', deviceId: 'dev-1', name: 'PC', level: 'full', createdAt: '2026-10-14T10:00:00Z' };
    const m = new WindowsStore();
    const t = await m.load();
    expect(t?.deviceId).toBe('dev-1');
    expect(t?.level).toBe('full');
    expect(t?.keys.privateKey).toBe(PRIVATE_HANDLE);
    await m.save({ ...t!, deviceId: 'dev-2' });
    expect(calls.at(-1)).toEqual({ command: 'identity_save', args: { deviceId: 'dev-2', name: 'PC', level: 'full' } });
  });
});

describe('adresy rdzenia', () => {
  it('gniazdo zdarzeń rdzenia', () => {
    expect(coreWsAddress('https://too.danaco-group.pl')).toBe('wss://too.danaco-group.pl/ws');
  });
});

describe('poprawka zegara wobec rdzenia', async () => {
  const { setFromHeaderDate, coreTime } = await import('../src/platform/time.ts');
  it('zegar komputera 2 h do tyłu (zła strefa) — podpisy dostają czas rdzenia', () => {
    const now = Date.now();
    const server = new Date(now + 7_200_000).toUTCString();
    expect(setFromHeaderDate(server, now - 100, now + 100)).toBeGreaterThan(7_190);
    expect(Math.abs(coreTime() - (Math.floor(now / 1000) + 7_200))).toBeLessThan(3);
  });
  it('drobne różnice i brak nagłówka nie zmieniają czasu', () => {
    const now = Date.now();
    expect(setFromHeaderDate(new Date(now + 2_000).toUTCString(), now, now)).toBe(0);
    expect(setFromHeaderDate(null, now, now)).toBe(0);
  });
});

describe('wspólny zegar z klientem webowym', async () => {
  const web = await import('../../web/src/core/time.ts');
  const windowTime = await import('../src/platform/time.ts');
  it('korekta ustawiona w Windows jest widoczna w podpisach klienta webowego (jedno przesunięcie)', () => {
    const now = Date.now();
    windowTime.setFromHeaderDate(new Date(now + 3_600_000).toUTCString(), now, now);
    expect(web.clockOffset()).toBeGreaterThan(3_590);
    expect(Math.abs(web.coreTime() - (Math.floor(now / 1000) + 3_600))).toBeLessThan(3);
    web.resetOffset();
    expect(windowTime.clockOffset()).toBe(0);
  });
});

describe('teksty rejestracji z contracts/schemas/text-pl.json', async () => {
  const { WindowsClient } = await import('../src/platform/client.ts');
  const { TEXT } = await import('../../web/src/text/pl.ts');
  const { COMPUTER_TEXT } = await import('../src/platform/screen-pairing.ts');
  const client = (answer: () => Promise<Response>) => new WindowsClient('https://rdzen.test', answer);

  it('błąd kodu parowania: tytuł i opis z TEXT.errors, kod w szczegółach', async () => {
    const k = client(async () => new Response(JSON.stringify({ code: 'E_PAIRING_CODE_INVALID', message: 'invalid code' }), { status: 400 }));
    const error = await k.register('ABCDEFGHJK', 'PC', 'KEY', {} as CryptoKey).then(() => { throw new Error('oczekiwano błędu'); }, (e: unknown) => e as { message: string; description: string; details: string });
    expect(error.message).toBe(TEXT.errors.codes.E_PAIRING_CODE_INVALID.title);
    expect(error.description).toBe(TEXT.errors.codes.E_PAIRING_CODE_INVALID.description);
    expect(error.details).toContain('E_PAIRING_CODE_INVALID');
  });

  it('brak sieci: E_OFFLINE z tekstem kontraktu', async () => {
    const k = client(async () => { throw new TypeError('fetch failed'); });
    const error = await k.register('ABCDEFGHJK', 'PC', 'KEY', {} as CryptoKey).then(() => { throw new Error('oczekiwano błędu'); }, (e: unknown) => e as { message: string; offline: boolean });
    expect(error.offline).toBe(true);
    expect(error.message).toBe(TEXT.errors.codes.E_OFFLINE.title);
  });

  it('ekran parowania komputera: własne są tylko treści o komputerze', () => {
    for (const [key, text] of Object.entries(COMPUTER_TEXT)) {
      expect(text, key).not.toMatch(/przeglądark/i);
    }
  });
});

describe('moduły podmieniane w kliencie webowym (vite.config.ts)', () => {
  it('podmiana eksportuje wszystkie nazwy oryginału z apps/web', async () => {
    const pairs = [
      [await import('../../web/src/ui/screen-pairing.ts'), await import('../src/platform/screen-pairing.ts')],
      [await import('../../web/src/core/signature.ts'), await import('../src/platform/signature.ts')],
    ] as const;
    for (const [original, substitution] of pairs) {
      expect(Object.keys(substitution)).toEqual(expect.arrayContaining(Object.keys(original)));
    }
  });
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
