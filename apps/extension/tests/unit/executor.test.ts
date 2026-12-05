// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/executor.test.ts
// Responsibility:   Implements executor.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeUrl, ErrorTools, formFields, executeAction, type AdapterBrowser } from '../../src/lib/executor.ts';

function stub(override: Partial<AdapterBrowser> = {}): { adapter: AdapterBrowser; calls: string[] } {
  const calls: string[] = [];
  const adapter: AdapterBrowser = {
    navigate: async (u) => { calls.push(`nawiguj:${u}`); },
    newTab: async (u) => { calls.push(`newTab:${u}`); return { tabId: 7 }; },
    click: async (s) => { calls.push(`klik:${s}`); return true; },
    fill: async (p) => { calls.push(`wypelnij:${p.length}`); return p.length; },
    read: async () => { calls.push('read'); return { title: 'T', address: 'https://x.pl/', content: 'text' }; },
    ...override,
  };
  return { adapter, calls };
}

test('bezpiecznyUrl: akceptuje http(s), odrzuca inne schematy i puste', () => {
  assert.equal(safeUrl('https://x.pl/a'), 'https://x.pl/a');
  assert.throws(() => safeUrl('javascript:alert(1)'), ErrorTools);
  assert.throws(() => safeUrl('file:///etc/passwd'), ErrorTools);
  assert.throws(() => safeUrl('chrome://settings'), ErrorTools);
  assert.throws(() => safeUrl(''), ErrorTools);
  assert.throws(() => safeUrl('no-address'), ErrorTools);
});

test('polaFormularza: pojedyncze pole i lista fields', () => {
  assert.deepEqual(formFields({ selector: '#a', value: 'x' }), [{ selector: '#a', value: 'x' }]);
  assert.deepEqual(formFields({ fields: [{ selector: '#a', value: '1' }, { selector: '#b', value: 2 }] }),
    [{ selector: '#a', value: '1' }, { selector: '#b', value: '2' }]);
  assert.throws(() => formFields({ fields: [] }), ErrorTools);
  assert.throws(() => formFields({ value: 'without-selector' }), ErrorTools);
});

test('browser.navigate: woła adapter i zwraca ok, actionId zachowany', async () => {
  const { adapter, calls } = stub();
  const w = await executeAction({ actionId: 'a1', tool: 'browser.navigate', args: { url: 'https://x.pl/' } }, adapter);
  assert.deepEqual(w, { actionId: 'a1', ok: true, result: { ok: true } });
  assert.deepEqual(calls, ['nawiguj:https://x.pl/']);
});

test('browser.navigate: zły adres → ok=false z błędem, bez wywołania adaptera', async () => {
  const { adapter, calls } = stub();
  const w = await executeAction({ actionId: 'a2', tool: 'browser.navigate', args: { url: 'javascript:1' } }, adapter);
  assert.equal(w.ok, false);
  assert.equal(w.actionId, 'a2');
  assert.match(w.error!, /http/);
  assert.deepEqual(calls, []);
});

test('browser.tab_open: nowa karta zwraca tabId', async () => {
  const { adapter } = stub();
  const w = await executeAction({ actionId: 'a3', tool: 'browser.tab_open', args: { url: 'https://x.pl/' } }, adapter);
  assert.deepEqual(w.result, { ok: true, tabId: 7 });
});

test('browser.click: brak elementu → ok=false', async () => {
  const { adapter } = stub({ click: async () => false });
  const w = await executeAction({ actionId: 'a4', tool: 'browser.click', args: { selector: '#brak' } }, adapter);
  assert.equal(w.ok, false);
  assert.match(w.error!, /Nie znaleziono elementu/);
});

test('browser.fill: liczy wypełnione pola; zero → ok=false', async () => {
  const ok = await executeAction({ actionId: 'a5', tool: 'browser.fill', args: { fields: [{ selector: '#a', value: '1' }, { selector: '#b', value: '2' }] } }, stub().adapter);
  assert.deepEqual(ok.result, { ok: true, filled: 2 });
  const zero = await executeAction({ actionId: 'a6', tool: 'browser.fill', args: { selector: '#x', value: 'y' } }, stub({ fill: async () => 0 }).adapter);
  assert.equal(zero.ok, false);
});

test('browser.read: zwraca oczyszczoną treść oznaczoną jako dane zewnętrzne', async () => {
  const ZW = String.fromCodePoint(0x200b);
  const { adapter } = stub({ read: async () => ({ title: `Ty${ZW}tuł`, address: 'https://x.pl/', selection: '', content: 'tekst strony' }) });
  const w = await executeAction({ actionId: 'a7', tool: 'browser.read', args: {} }, adapter);
  assert.equal(w.ok, true);
  const r = w.result as Record<string, unknown>;
  assert.equal(r['source'], 'web');
  assert.equal(r['trust'], 'external');
  assert.equal(r['title'], 'Tytuł', 'znaki niewidoczne usunięte');
  assert.equal(r['pageText'], 'tekst strony');
});

test('nieznane narzędzie → ok=false', async () => {
  const w = await executeAction({ actionId: 'a8', tool: 'browser.cokolwiek', args: {} }, stub().adapter);
  assert.equal(w.ok, false);
  assert.match(w.error!, /Nieznane narzędzie/);
});

test('wyjątek adaptera → ok=false z komunikatem', async () => {
  const { adapter } = stub({ navigate: async () => { throw new Error('karta zniknęła'); } });
  const w = await executeAction({ actionId: 'a9', tool: 'browser.navigate', args: { url: 'https://x.pl/' } }, adapter);
  assert.equal(w.ok, false);
  assert.equal(w.error, 'karta zniknęła');
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
