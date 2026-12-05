// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/unit/manifest.test.ts
// Responsibility:   Implements manifest.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildManifest, ID_GECKO } from '../../scripts/manifest.mjs';

const root = join(import.meta.dirname, '..', '..');

test('Chromium: poziom full — uprawnienia maksymalne, stały skrypt treści, panel boczny, skróty (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Poziom urządzeń”)', () => {
  const m = buildManifest('chromium', { version: '0.1.0' });
  assert.equal(m.manifest_version, 3);
  assert.deepEqual([...m.permissions].sort(), ['contextMenus', 'notifications', 'scripting', 'sidePanel', 'storage', 'tabs']);
  assert.ok(!m.permissions.includes('activeTab'), 'tabs + <all_urls> zastępują activeTab');
  assert.deepEqual(m.host_permissions, ['<all_urls>']);
  assert.deepEqual(m.content_scripts, [{ matches: ['<all_urls>'], js: ['content.js'], run_at: 'document_idle', all_frames: false }]);
  assert.equal(m.optional_host_permissions, undefined);
  assert.equal(m.side_panel.default_path, 'panel.html');
  assert.equal(m.action.default_popup, 'popup.html');
  assert.deepEqual(Object.keys(m.commands).sort(), ['_execute_action', 'ask-about-page', 'conversation-voice', 'open-panel']);
  assert.equal(m.commands['conversation-voice'].suggested_key.default, 'Alt+Shift+M');
  assert.ok(Object.values(m.commands).filter((k) => (k as { suggested_key?: unknown }).suggested_key).length <= 4, 'Chromium przyjmuje najwyżej 4 sugerowane skróty');
  assert.match(m.content_security_policy.extension_pages, /media-src blob:;/);
  assert.match(m.content_security_policy.extension_pages, /script-src 'self';/);
  assert.match(m.content_security_policy.extension_pages, /connect-src 'self' https:\/\/too\.danaco-group\.pl wss:\/\/too\.danaco-group\.pl;/);
  assert.ok(!m.content_security_policy.extension_pages.includes('127.0.0.1'));
});

test('Firefox: gecko.id, skrypt tła, sidebar_action, deklaracja zbierania danych, poziom full', () => {
  const m = buildManifest('firefox', { version: '0.1.0' });
  assert.equal(m.browser_specific_settings.gecko.id, ID_GECKO);
  assert.deepEqual(m.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'] });
  assert.deepEqual(m.background, { scripts: ['background.js'] });
  assert.equal(m.sidebar_action.default_panel, 'panel.html');
  assert.ok(!m.permissions.includes('sidePanel'));
  assert.deepEqual(m.host_permissions, ['<all_urls>']);
  assert.deepEqual(m.content_scripts, [{ matches: ['<all_urls>'], js: ['content.js'], run_at: 'document_idle', all_frames: false }]);
  assert.ok('_execute_sidebar_action' in m.commands);
  assert.ok('conversation-voice' in m.commands);
});

test('E2E: host_permissions i skrypt treści ograniczone do atrapy (bez <all_urls> w teście)', () => {
  const m = buildManifest('chromium', { version: '0.1.0', core: 'http://127.0.0.1:8080', e2e: true });
  assert.deepEqual(m.host_permissions, ['http://127.0.0.1/*']);
  assert.deepEqual(m.content_scripts[0].matches, ['http://127.0.0.1/*']);
  assert.ok(!JSON.stringify(m).includes('<all_urls>'));
});

for (const target of ['chromium', 'firefox']) {
  test(`paczka produkcyjna ${target}: bez haczyków testowych i adresów atrapy`, { skip: !existsSync(join(root, 'dist', target)) }, () => {
    const directory = join(root, 'dist', target);
    const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
    assert.deepEqual(manifest.host_permissions, ['<all_urls>']);
    for (const file of readdirSync(directory).filter((p) => p.endsWith('.js'))) {
      const code = readFileSync(join(directory, file), 'utf8');
      assert.ok(!code.includes('__tooE2E') && !code.includes('__tooPanelE2E'), `${file}: haczyk E2E w paczce`);
      assert.ok(!code.includes('127.0.0.1'), `${file}: adres atrapy w paczce`);
      assert.ok(!/\beval\(|new Function\(/.test(code), `${file}: eval`);
      // dozwolone tylko czyszczenie (innerHTML = "" z walidacji pól klienta webowego) — bez wstawiania znaczników
      assert.ok(!code.replace(/innerHTML\s*=\s*""/g, '').includes('innerHTML'), `${file}: innerHTML`);
    }
  });
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
