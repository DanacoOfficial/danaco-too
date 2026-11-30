// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bezpiecznyUrl, BladNarzedzia, polaFormularza, wykonajDzialanie, type AdapterPrzegladarki } from '../../src/lib/wykonawca.ts';

function atrapa(nadpisz: Partial<AdapterPrzegladarki> = {}): { adapter: AdapterPrzegladarki; wywolania: string[] } {
  const wywolania: string[] = [];
  const adapter: AdapterPrzegladarki = {
    nawiguj: async (u) => { wywolania.push(`nawiguj:${u}`); },
    nowaKarta: async (u) => { wywolania.push(`nowaKarta:${u}`); return { tabId: 7 }; },
    klik: async (s) => { wywolania.push(`klik:${s}`); return true; },
    wypelnij: async (p) => { wywolania.push(`wypelnij:${p.length}`); return p.length; },
    czytaj: async () => { wywolania.push('czytaj'); return { tytul: 'T', adres: 'https://x.pl/', tresc: 'tekst' }; },
    ...nadpisz,
  };
  return { adapter, wywolania };
}

test('bezpiecznyUrl: akceptuje http(s), odrzuca inne schematy i puste', () => {
  assert.equal(bezpiecznyUrl('https://x.pl/a'), 'https://x.pl/a');
  assert.throws(() => bezpiecznyUrl('javascript:alert(1)'), BladNarzedzia);
  assert.throws(() => bezpiecznyUrl('file:///etc/passwd'), BladNarzedzia);
  assert.throws(() => bezpiecznyUrl('chrome://settings'), BladNarzedzia);
  assert.throws(() => bezpiecznyUrl(''), BladNarzedzia);
  assert.throws(() => bezpiecznyUrl('nie-adres'), BladNarzedzia);
});

test('polaFormularza: pojedyncze pole i lista fields', () => {
  assert.deepEqual(polaFormularza({ selector: '#a', value: 'x' }), [{ selector: '#a', value: 'x' }]);
  assert.deepEqual(polaFormularza({ fields: [{ selector: '#a', value: '1' }, { selector: '#b', value: 2 }] }),
    [{ selector: '#a', value: '1' }, { selector: '#b', value: '2' }]);
  assert.throws(() => polaFormularza({ fields: [] }), BladNarzedzia);
  assert.throws(() => polaFormularza({ value: 'bez-selektora' }), BladNarzedzia);
});

test('browser.navigate: woła adapter i zwraca ok, actionId zachowany', async () => {
  const { adapter, wywolania } = atrapa();
  const w = await wykonajDzialanie({ actionId: 'a1', tool: 'browser.navigate', args: { url: 'https://x.pl/' } }, adapter);
  assert.deepEqual(w, { actionId: 'a1', ok: true, result: { ok: true } });
  assert.deepEqual(wywolania, ['nawiguj:https://x.pl/']);
});

test('browser.navigate: zły adres → ok=false z błędem, bez wywołania adaptera', async () => {
  const { adapter, wywolania } = atrapa();
  const w = await wykonajDzialanie({ actionId: 'a2', tool: 'browser.navigate', args: { url: 'javascript:1' } }, adapter);
  assert.equal(w.ok, false);
  assert.equal(w.actionId, 'a2');
  assert.match(w.error!, /http/);
  assert.deepEqual(wywolania, []);
});

test('browser.tab_open: nowa karta zwraca tabId', async () => {
  const { adapter } = atrapa();
  const w = await wykonajDzialanie({ actionId: 'a3', tool: 'browser.tab_open', args: { url: 'https://x.pl/' } }, adapter);
  assert.deepEqual(w.result, { ok: true, tabId: 7 });
});

test('browser.click: brak elementu → ok=false', async () => {
  const { adapter } = atrapa({ klik: async () => false });
  const w = await wykonajDzialanie({ actionId: 'a4', tool: 'browser.click', args: { selector: '#brak' } }, adapter);
  assert.equal(w.ok, false);
  assert.match(w.error!, /Nie znaleziono elementu/);
});

test('browser.fill: liczy wypełnione pola; zero → ok=false', async () => {
  const ok = await wykonajDzialanie({ actionId: 'a5', tool: 'browser.fill', args: { fields: [{ selector: '#a', value: '1' }, { selector: '#b', value: '2' }] } }, atrapa().adapter);
  assert.deepEqual(ok.result, { ok: true, filled: 2 });
  const zero = await wykonajDzialanie({ actionId: 'a6', tool: 'browser.fill', args: { selector: '#x', value: 'y' } }, atrapa({ wypelnij: async () => 0 }).adapter);
  assert.equal(zero.ok, false);
});

test('browser.read: zwraca oczyszczoną treść oznaczoną jako dane zewnętrzne', async () => {
  const ZW = String.fromCodePoint(0x200b);
  const { adapter } = atrapa({ czytaj: async () => ({ tytul: `Ty${ZW}tuł`, adres: 'https://x.pl/', zaznaczenie: '', tresc: 'tekst strony' }) });
  const w = await wykonajDzialanie({ actionId: 'a7', tool: 'browser.read', args: {} }, adapter);
  assert.equal(w.ok, true);
  const r = w.result as Record<string, unknown>;
  assert.equal(r['source'], 'web');
  assert.equal(r['trust'], 'external');
  assert.equal(r['title'], 'Tytuł', 'znaki niewidoczne usunięte');
  assert.equal(r['pageText'], 'tekst strony');
});

test('nieznane narzędzie → ok=false', async () => {
  const w = await wykonajDzialanie({ actionId: 'a8', tool: 'browser.cokolwiek', args: {} }, atrapa().adapter);
  assert.equal(w.ok, false);
  assert.match(w.error!, /Nieznane narzędzie/);
});

test('wyjątek adaptera → ok=false z komunikatem', async () => {
  const { adapter } = atrapa({ nawiguj: async () => { throw new Error('karta zniknęła'); } });
  const w = await wykonajDzialanie({ actionId: 'a9', tool: 'browser.navigate', args: { url: 'https://x.pl/' } }, adapter);
  assert.equal(w.ok, false);
  assert.equal(w.error, 'karta zniknęła');
});
