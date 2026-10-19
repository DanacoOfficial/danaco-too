// Sterownik rozmowy panelu: odmowa podpisu (401 / 4401) nie wylogowuje, odwołanie (4403) tak; skrzynka nadawcza nie wysyła do złej rozmowy.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Envelope } from '@danaco-too/contract';
import { generujPare } from '../../../web/src/core/podpis.ts';
import { zerujPrzesuniecie } from '../../../web/src/core/czas.ts';
import { BladRdzenia } from '../../../web/src/core/klient.ts';
import { TEKST } from '../../../web/src/tekst/pl.ts';
import type { GniazdoWs } from '../../../web/src/core/ws.ts';
import { SterownikRozmowy, type ZdarzeniaSterownika } from '../../src/lib/rozmowa.ts';

(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: { local: { get: async () => ({}), set: async () => undefined, remove: async () => undefined } },
};

class AtrapaGniazda implements GniazdoWs {
  onopen: ((z: unknown) => void) | null = null;
  onmessage: ((z: { data: unknown }) => void) | null = null;
  onerror: ((z: unknown) => void) | null = null;
  onclose: ((z: { code: number; reason?: string }) => void) | null = null;
  wyslane: string[] = [];
  send(dane: string): void { this.wyslane.push(dane); }
  close(kod = 1000): void { this.onclose?.({ code: kod }); }
  odbierz(typ: string, ladunek: unknown = {}): void {
    this.onmessage?.({ data: JSON.stringify({ type: typ, id: 'x', sessionId: 'system', payload: ladunek, status: 'ok', timestamp: new Date().toISOString() }) });
  }
}

const natychmiast = (): Promise<void> => new Promise((r) => setImmediate(r));

async function poczekajNa(warunek: () => boolean, opis: string): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (warunek()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`Nie doczekano warunku: ${opis}`);
}

interface Uklad {
  sterownik: SterownikRozmowy;
  gniazda: AtrapaGniazda[];
  wylogowania: string[];
  bledy: string[];
  wywolania: { metoda: string; argumenty: unknown[] }[];
}

/** Sterownik z atrapą klienta; `zalozRozmowe` odpowiada wg kolejki (Error = odrzucenie, napis = identyfikator rozmowy). */
async function zbuduj(zalozenia: (string | Error)[] = []): Promise<Uklad> {
  const para = await generujPare();
  const wywolania: Uklad['wywolania'] = [];
  const kolejka = [...zalozenia];
  const klient = {
    historiaPelna: async (...a: unknown[]) => { wywolania.push({ metoda: 'historiaPelna', argumenty: a }); return { conversationId: String(a[0]), items: [], hasMore: false }; },
    zalozRozmowe: async (...a: unknown[]) => {
      wywolania.push({ metoda: 'zalozRozmowe', argumenty: a });
      const nastepny = kolejka.shift() ?? new BladRdzenia('E_OFFLINE', undefined, 0);
      if (nastepny instanceof Error) throw nastepny;
      return { conversationId: nastepny };
    },
    wyslij: async (...a: unknown[]) => { wywolania.push({ metoda: 'wyslij', argumenty: a }); return { conversationId: String(a[0]), messageId: 'm', duplicate: false }; },
    // zapas SSE nie jest tu potrzebny: strumień kończy się od razu
    strumien: async () => undefined,
  };
  const gniazda: AtrapaGniazda[] = [];
  const wylogowania: string[] = [];
  const bledy: string[] = [];
  const zdarzenia: ZdarzeniaSterownika = { zmiana: () => undefined, blad: (t) => { bledy.push(t); }, wylogowano: (p) => { wylogowania.push(p); } };
  const tozsamosc = { klucze: { prywatny: para.prywatny, publiczny: para.publiczny }, kluczPubliczny: '', deviceId: 'dev-1', utworzono: 't' };
  const sterownik = new SterownikRozmowy(klient as never, tozsamosc, zdarzenia, () => { const g = new AtrapaGniazda(); gniazda.push(g); return g; });
  return { sterownik, gniazda, wylogowania, bledy, wywolania };
}

function koperta(typ: string, ladunek: Record<string, unknown> = {}): Envelope {
  return { type: typ, id: 'k', sessionId: 'system', payload: ladunek, status: 'ok', timestamp: new Date().toISOString() } as Envelope;
}

function obsluz(u: Uklad, k: Envelope): void {
  (u.sterownik as unknown as { obsluz(k: Envelope): void }).obsluz(k);
}

async function doGotowosci(u: Uklad, nr: number): Promise<AtrapaGniazda> {
  await poczekajNa(() => u.gniazda.length > nr, `gniazdo ${nr}`);
  const g = u.gniazda[nr]!;
  g.odbierz('stream.ready', { deviceId: 'dev-1', resumed: false });
  return g;
}

// --- CLI-01: tożsamość znika tylko po odwołaniu ---

test('4401 po stream.ready (timeout okresowego wyzwania) to zwykłe rozłączenie: bez wylogowania, z ponownym łączeniem', async (t: TestContext) => {
  const u = await zbuduj();
  t.after(() => u.sterownik.stop());
  u.sterownik.start();
  const g = await doGotowosci(u, 0);
  await poczekajNa(() => u.sterownik.polaczenie === 'ok', 'stan ok');
  g.onclose?.({ code: 4401 });
  await poczekajNa(() => u.sterownik.polaczenie === 'offline', 'rozłączenie');
  await natychmiast();
  assert.deepEqual(u.wylogowania, []);
  assert.deepEqual(u.bledy, []);
});

test('4403 (urządzenie odwołane) wylogowuje panel', async (t: TestContext) => {
  const u = await zbuduj();
  t.after(() => u.sterownik.stop());
  u.sterownik.start();
  const g = await doGotowosci(u, 0);
  g.onclose?.({ code: 4403 });
  await poczekajNa(() => u.wylogowania.length === 1, 'wylogowanie');
  assert.match(u.wylogowania[0]!, /odwołane/);
});

test('4401 przed gotowością nie wylogowuje; po trzech odmowach przy poprawnym zegarze panel proponuje ponowne parowanie', async (t: TestContext) => {
  zerujPrzesuniecie();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const u = await zbuduj();
  t.after(() => u.sterownik.stop());
  u.sterownik.start();
  for (let i = 0; i < 3; i += 1) {
    await poczekajNa(() => u.gniazda.length > i, `gniazdo ${i}`);
    u.gniazda[i]!.onclose?.({ code: 4401 });
    await natychmiast();
    await natychmiast();
    assert.equal(u.bledy.length, i < 2 ? 0 : 1, `po odmowie ${i + 1}`);
    t.mock.timers.tick(1000 * 2 ** i);
    await natychmiast();
  }
  assert.deepEqual(u.bledy, [TEKST.parowanie.proponujPonowneParowanie]);
  assert.deepEqual(u.wylogowania, [], 'tożsamość zostaje; brak automatycznego kasowania');
});

// --- CLI-03: historia stronami ---

test('otwarcie rozmowy pobiera całą historię (historiaPelna), nie jedną stronę', async () => {
  const u = await zbuduj();
  await u.sterownik.otworz('r1');
  assert.deepEqual(u.wywolania.map((w) => w.metoda), ['historiaPelna']);
  assert.equal(u.sterownik.rozmowa.rozmowaId, 'r1');
});

// --- CLI-04: skrzynka nadawcza ---

test('wpis skrzynki bez rozmowy trafia do rozmowy założonej przy wysyłce skrzynki, nigdy pod pustym identyfikatorem', async () => {
  const u = await zbuduj([new BladRdzenia('E_OFFLINE', undefined, 0), 'r-nowa']);
  assert.equal(await u.sterownik.wyslij('Treść wiadomości'), false);
  assert.equal(u.sterownik.rozmowa.rozmowaId, null);
  obsluz(u, koperta('stream.ready', { resumed: true }));
  await poczekajNa(() => u.wywolania.some((w) => w.metoda === 'wyslij'), 'wysyłka skrzynki');
  const wyslane = u.wywolania.filter((w) => w.metoda === 'wyslij');
  assert.equal(wyslane.length, 1);
  assert.equal(wyslane[0]!.argumenty[0], 'r-nowa');
  assert.equal(wyslane[0]!.argumenty[1], 'Treść wiadomości');
  assert.equal(u.sterownik.rozmowa.rozmowaId, 'r-nowa');
  assert.ok(u.wywolania.every((w) => w.metoda !== 'wyslij' || w.argumenty[0] !== ''));
});

test('otwarcie innej rozmowy porzuca osierocony wpis z komunikatem i nie wysyła go do tej rozmowy', async () => {
  const u = await zbuduj([new BladRdzenia('E_OFFLINE', undefined, 0)]);
  await u.sterownik.wyslij('Wiadomość bez rozmowy');
  await u.sterownik.otworz('inna');
  assert.deepEqual(u.bledy.filter((b) => b === TEKST.rozmowa.porzuconoNiewyslane), [TEKST.rozmowa.porzuconoNiewyslane]);
  obsluz(u, koperta('stream.ready', { resumed: true }));
  await natychmiast();
  await natychmiast();
  assert.equal(u.wywolania.filter((w) => w.metoda === 'wyslij').length, 0);
  assert.equal(u.wywolania.filter((w) => w.metoda === 'zalozRozmowe').length, 1, 'bez dodatkowego zakładania rozmowy dla porzuconego wpisu');
});

test('nowa rozmowa również porzuca osierocone wpisy', async () => {
  const u = await zbuduj([new BladRdzenia('E_OFFLINE', undefined, 0)]);
  await u.sterownik.wyslij('Wiadomość bez rozmowy');
  u.sterownik.nowa();
  assert.ok(u.bledy.includes(TEKST.rozmowa.porzuconoNiewyslane));
  obsluz(u, koperta('stream.ready', { resumed: true }));
  await natychmiast();
  assert.equal(u.wywolania.filter((w) => w.metoda === 'wyslij').length, 0);
});

test('błąd jednej pozycji skrzynki nie wstrzymuje kolejnych (continue, nie break)', async () => {
  const u = await zbuduj([
    new BladRdzenia('E_OFFLINE', undefined, 0), new BladRdzenia('E_OFFLINE', undefined, 0), // dwie nieudane wysyłki użytkownika
    new BladRdzenia('E_OFFLINE', undefined, 0), 'r2', // skrzynka: pierwsza pozycja nie zakłada rozmowy, druga tak
  ]);
  await u.sterownik.wyslij('pierwsza');
  await u.sterownik.wyslij('druga');
  obsluz(u, koperta('stream.ready', { resumed: true }));
  await poczekajNa(() => u.wywolania.some((w) => w.metoda === 'wyslij'), 'wysyłka drugiej pozycji');
  const wyslane = u.wywolania.filter((w) => w.metoda === 'wyslij');
  assert.deepEqual(wyslane.map((w) => [w.argumenty[0], w.argumenty[1]]), [['r2', 'druga']]);
});
