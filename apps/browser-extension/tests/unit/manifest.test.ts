import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const build = spawnSync(process.execPath, ['scripts/build.mjs', '--pack'], { cwd: root, encoding: 'utf8' });
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const read = (p: string) => readFileSync(path.join(root, 'dist', p), 'utf8');

test('budowa produkcyjna kończy się powodzeniem i daje paczkę ≤ 500 KB', () => {
  assert.equal(build.status, 0, build.stderr + build.stdout);
  const zip = statSync(path.join(root, 'out', `danaco-too-extension-${pkg.version}.zip`));
  assert.ok(zip.size > 1000 && zip.size <= 500 * 1024, `rozmiar ${zip.size}`);
});

test('manifest: uprawnienia minimalne, host tylko rdzeń, brak skryptów treści', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.equal(m.manifest_version, 3);
  assert.equal(m.version, pkg.version);
  assert.deepEqual([...m.permissions].sort(), ['activeTab', 'contextMenus', 'scripting', 'sidePanel', 'storage']);
  assert.deepEqual(m.host_permissions, ['https://too.danaco-group.pl/*']);
  assert.equal(m.optional_host_permissions, undefined);
  assert.equal(m.content_scripts, undefined);
  assert.equal(m.web_accessible_resources, undefined);
  assert.equal(m.side_panel.default_path, 'sidepanel.html');
});

test('CSP bez unsafe-eval i unsafe-inline, połączenia tylko z rdzeniem', () => {
  const csp: string = JSON.parse(read('manifest.json')).content_security_policy.extension_pages;
  assert.ok(!/unsafe-eval|unsafe-inline|wasm-unsafe-eval/.test(csp), csp);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /connect-src 'self' https:\/\/too\.danaco-group\.pl wss:\/\/too\.danaco-group\.pl(;|$)/);
  assert.ok(!csp.includes('127.0.0.1'), 'kompilacja produkcyjna nie zna atrapy rdzenia');
});

test('pakiet: brak eval/new Function, brak haczyka E2E i trybu atrapy', () => {
  for (const f of ['background.js', 'sidepanel.js']) {
    const code = read(f);
    assert.ok(!/\beval\s*\(|new Function\s*\(/.test(code), `${f}: eval`);
    assert.ok(!code.includes('__tooE2E') && !code.includes('e2eTargetTab'), `${f}: haczyk E2E`);
    assert.ok(!code.includes('/v1/ws'), `${f}: ścieżki atrapy`);
  }
  const html = read('sidepanel.html');
  assert.ok(!/<script(?![^>]*\bsrc=)/.test(html) && !/\son\w+=/.test(html) && !/\sstyle=/.test(html), 'inline w HTML');
});
