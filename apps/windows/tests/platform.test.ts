// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { beforeEach, describe, expect, it, vi } from 'vitest';

const wywolania: { polecenie: string; argumenty?: Record<string, unknown> }[] = [];
let tozsamosc: Record<string, unknown> | null = null;

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (polecenie: string, argumenty?: Record<string, unknown>) => {
    wywolania.push({ polecenie, argumenty });
    if (polecenie === 'podpisz_tekst') return `podpis(${String(argumenty?.['tekst']).split('\n')[0]})`;
    if (polecenie === 'klucz_utworz') return 'KLUCZ-PUBLICZNY';
    if (polecenie === 'podpisz_potwierdzenie') return { method: 'biometric', signedAt: 5, signature: 'podpis(DANACO-TOO-CONFIRM-V1)' };
    if (polecenie === 'tozsamosc_wczytaj') return tozsamosc;
    return null;
  },
}));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }));

const { naglowkiPodpisu, generujPare, kluczPublicznyBase64, zlozPotwierdzenie, tekstWyzwania, UCHWYT_PRYWATNY, POTWIERDZENIE_NATYWNE } = await import('../src/platform/signature.ts');
const { MagazynWindows } = await import('../src/platform/storage.ts');
const { adresWsRdzenia } = await import('../src/platform/native.ts');

beforeEach(() => {
  wywolania.length = 0;
  tozsamosc = null;
});

describe('podpis przez Menedżer poświadczeń', () => {
  it('nagłówki żądania podpisuje Rust tekstem protokołu DANACO-TOO-V1', async () => {
    const n = await naglowkiPodpisu(UCHWYT_PRYWATNY, 'post', '/api/conversations', '{}', 'dev-1', 1700000000, 'n'.repeat(32));
    expect(n['X-Too-Device']).toBe('dev-1');
    expect(n['X-Too-Signature']).toBe('podpis(DANACO-TOO-V1)');
    const tekst = String(wywolania.find((w) => w.polecenie === 'podpisz_tekst')?.argumenty?.['tekst']);
    const wiersze = tekst.split('\n');
    expect(wiersze).toHaveLength(7);
    expect(wiersze[1]).toBe('POST');
    expect(wiersze[3]).toBe('44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a');
  });

  it('rejestracja nie wysyła X-Too-Device', async () => {
    const n = await naglowkiPodpisu(UCHWYT_PRYWATNY, 'POST', '/api/devices/registration', '{}', 'register');
    expect(n['X-Too-Device']).toBeUndefined();
  });

  it('klucz tworzy Rust, a interfejs dostaje tylko uchwyty', async () => {
    const para = await generujPare();
    expect(wywolania.map((w) => w.polecenie)).toEqual(['klucz_utworz']);
    expect(para.prywatny.type).toBe('private');
    expect(await kluczPublicznyBase64(para.publiczny)).toBe('KLUCZ-PUBLICZNY');
  });

  it('potwierdzenie działania krytycznego składa Rust po zgodzie Hello, nie podpisz_tekst', async () => {
    const p = await zlozPotwierdzenie(UCHWYT_PRYWATNY, 'dev-1', 'access.add', { b: 1, a: 2 }, 'device_password', 5);
    expect(p).toEqual({ method: 'biometric', signedAt: 5, signature: 'podpis(DANACO-TOO-CONFIRM-V1)' });
    // Do Rust idą tylko działanie i ciało; skrót, metodę, czas i deviceId wyznacza warstwa natywna.
    expect(wywolania).toEqual([{ polecenie: 'podpisz_potwierdzenie', argumenty: { akcja: 'access.add', cialo: { b: 1, a: 2 } } }]);
    expect(POTWIERDZENIE_NATYWNE).toBe(true);
  });

  it('wyzwanie WS pochodzi z klienta webowego', () => {
    expect(tekstWyzwania('abc', 'dev-1')).toBe('DANACO-TOO-WS-V1\nabc\ndev-1');
  });
});

describe('magazyn tożsamości', () => {
  it('brak poświadczenia = brak tożsamości (ekran logowania)', async () => {
    expect(await new MagazynWindows().wczytaj()).toBeNull();
  });

  it('odłączenie idzie przez zgodę Hello (usun), a unieważnienie po odwołaniu osobnym poleceniem', async () => {
    const m = new MagazynWindows();
    await m.usun();
    await m.uniewaznij();
    expect(wywolania.map((w) => w.polecenie)).toEqual(['tozsamosc_usun', 'tozsamosc_uniewaznij']);
  });

  it('mapuje tożsamość z Rust i zapisuje wynik parowania', async () => {
    tozsamosc = { kluczPubliczny: 'K', deviceId: 'dev-1', nazwa: 'PC', poziom: 'full', utworzono: '2026-10-14T10:00:00Z' };
    const m = new MagazynWindows();
    const t = await m.wczytaj();
    expect(t?.deviceId).toBe('dev-1');
    expect(t?.poziom).toBe('full');
    expect(t?.klucze.prywatny).toBe(UCHWYT_PRYWATNY);
    await m.zapisz({ ...t!, deviceId: 'dev-2' });
    expect(wywolania.at(-1)).toEqual({ polecenie: 'tozsamosc_zapisz', argumenty: { deviceId: 'dev-2', nazwa: 'PC', poziom: 'full' } });
  });
});

describe('adresy rdzenia', () => {
  it('gniazdo zdarzeń rdzenia', () => {
    expect(adresWsRdzenia('https://too.danaco-group.pl')).toBe('wss://too.danaco-group.pl/ws');
  });
});

describe('poprawka zegara wobec rdzenia', async () => {
  const { ustawZNaglowkaDate, czasRdzenia } = await import('../src/platform/time.ts');
  it('zegar komputera 2 h do tyłu (zła strefa) — podpisy dostają czas rdzenia', () => {
    const teraz = Date.now();
    const serwer = new Date(teraz + 7_200_000).toUTCString();
    expect(ustawZNaglowkaDate(serwer, teraz - 100, teraz + 100)).toBeGreaterThan(7_190);
    expect(Math.abs(czasRdzenia() - (Math.floor(teraz / 1000) + 7_200))).toBeLessThan(3);
  });
  it('drobne różnice i brak nagłówka nie zmieniają czasu', () => {
    const teraz = Date.now();
    expect(ustawZNaglowkaDate(new Date(teraz + 2_000).toUTCString(), teraz, teraz)).toBe(0);
    expect(ustawZNaglowkaDate(null, teraz, teraz)).toBe(0);
  });
});

describe('wspólny zegar z klientem webowym', async () => {
  const web = await import('../../web/src/core/time.ts');
  const okno = await import('../src/platform/time.ts');
  it('korekta ustawiona w Windows jest widoczna w podpisach klienta webowego (jedno przesunięcie)', () => {
    const teraz = Date.now();
    okno.ustawZNaglowkaDate(new Date(teraz + 3_600_000).toUTCString(), teraz, teraz);
    expect(web.przesuniecieZegara()).toBeGreaterThan(3_590);
    expect(Math.abs(web.czasRdzenia() - (Math.floor(teraz / 1000) + 3_600))).toBeLessThan(3);
    web.zerujPrzesuniecie();
    expect(okno.przesuniecieZegara()).toBe(0);
  });
});

describe('teksty rejestracji z contracts/schemas/text-pl.json', async () => {
  const { KlientWindows } = await import('../src/platform/client.ts');
  const { TEKST } = await import('../../web/src/text/pl.ts');
  const { TEKST_KOMPUTERA } = await import('../src/platform/screen-pairing.ts');
  const klient = (odpowiedz: () => Promise<Response>) => new KlientWindows('https://rdzen.test', odpowiedz);

  it('błąd kodu parowania: tytuł i opis z TEKST.bledy, kod w szczegółach', async () => {
    const k = klient(async () => new Response(JSON.stringify({ code: 'E_PAIRING_CODE_INVALID', message: 'invalid code' }), { status: 400 }));
    const blad = await k.zarejestruj('ABCDEFGHJK', 'PC', 'KLUCZ', {} as CryptoKey).then(() => { throw new Error('oczekiwano błędu'); }, (e: unknown) => e as { message: string; opis: string; szczegoly: string });
    expect(blad.message).toBe(TEKST.bledy.kody.E_PAIRING_CODE_INVALID.tytul);
    expect(blad.opis).toBe(TEKST.bledy.kody.E_PAIRING_CODE_INVALID.opis);
    expect(blad.szczegoly).toContain('E_PAIRING_CODE_INVALID');
  });

  it('brak sieci: E_OFFLINE z tekstem kontraktu', async () => {
    const k = klient(async () => { throw new TypeError('fetch failed'); });
    const blad = await k.zarejestruj('ABCDEFGHJK', 'PC', 'KLUCZ', {} as CryptoKey).then(() => { throw new Error('oczekiwano błędu'); }, (e: unknown) => e as { message: string; offline: boolean });
    expect(blad.offline).toBe(true);
    expect(blad.message).toBe(TEKST.bledy.kody.E_OFFLINE.tytul);
  });

  it('ekran parowania komputera: własne są tylko treści o komputerze', () => {
    for (const [klucz, tekst] of Object.entries(TEKST_KOMPUTERA)) {
      expect(tekst, klucz).not.toMatch(/przeglądark/i);
    }
  });
});

describe('moduły podmieniane w kliencie webowym (vite.config.ts)', () => {
  it('podmiana eksportuje wszystkie nazwy oryginału z apps/web', async () => {
    const pary = [
      [await import('../../web/src/ui/screen-pairing.ts'), await import('../src/platform/screen-pairing.ts')],
      [await import('../../web/src/core/signature.ts'), await import('../src/platform/signature.ts')],
    ] as const;
    for (const [oryginal, podmiana] of pary) {
      expect(Object.keys(podmiana)).toEqual(expect.arrayContaining(Object.keys(oryginal)));
    }
  });
});
