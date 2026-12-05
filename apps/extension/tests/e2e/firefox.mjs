// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/e2e/firefox.mjs
// Responsibility:   Implements firefox.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl

// E2E Firefox: rozszerzenie (dist-e2e/firefox) instalowane jako dodatek tymczasowy przez geckodriver (WebDriver W3C,
// /moz/addon/install) w Firefoksie z pakietu Playwright, strony panelu i okienka otwierane pod stałym UUID moz-extension.
// Uruchomienie: node tests/e2e/firefox.mjs  (zrzuty w out/zrzuty/firefox-*.png, kod wyjścia 1 przy błędzie)
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { zipDirectory } from '../../scripts/zip.mjs';
import { ID_GECKO } from '../../scripts/manifest.mjs';
import { appDirectory, screenshotDirectory, CODE, PAGES_PORT, GECKO_PORT, FIREFOX_BIN, processEnvironment, controlStub, startStubs, SELECTION, buildE2E } from './environment.mjs';

// Ścieżka do Firefoksa wyłącznie z DANACO_TOO_FIREFOX_BIN — bez twardego fallbacku do ścieżki jednej maszyny (nieprzenośnej).
const FIREFOX = FIREFOX_BIN;
if (!FIREFOX) throw new Error('Ustaw DANACO_TOO_FIREFOX_BIN na ścieżkę binarki Firefoksa (np. z pakietu Playwright: npx playwright install firefox).');
const PORT_GD = GECKO_PORT;
const UUID = randomUUID();
const BASE = `moz-extension://${UUID}`;
const GD = `http://127.0.0.1:${PORT_GD}`;
let session;

async function wd(method, path, body) {
  const r = await fetch(`${GD}${path}`, { method: method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${data.value?.error} ${data.value?.message}`);
  return data.value;
}
const s = (path) => `/session/${session}${path}`;
const js = (script, ...args) => wd('POST', s('/execute/sync'), { script: script, args });
const jsAsync = (script, ...args) => wd('POST', s('/execute/async'), { script: script, args });
/** Nawigacja; strony moz-extension:// WebDriver blokuje w kontekście treści, więc ładuje je kontekst chrome (zasada systemowa). */
async function go(address) {
  if (!address.startsWith('moz-extension:')) return wd('POST', s('/url'), { url: address });
  await wd('POST', s('/moz/context'), { context: 'chrome' });
  try {
    await js(`const okno = Services.wm.getMostRecentWindow('navigator:browser');
      okno.gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });`, address);
  } finally {
    await wd('POST', s('/moz/context'), { context: 'content' });
  }
  await wait(`załadowanie ${address}`, async () => (await wd('GET', s('/url'))) === address && (await js('return document.readyState')) === 'complete');
}

async function wait(description, condition, ms = 15_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await condition(); if (last) return last; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Nie doczekano: ${description} (${last})`);
}

async function screenshot(name) {
  await new Promise((r) => setTimeout(r, 450)); // animacje wejścia (280 ms)
  writeFileSync(path.join(screenshotDirectory, `${name}.png`), Buffer.from(await wd('GET', s('/screenshot')), 'base64'));
  console.log(`zrzut: ${name}.png`);
}

async function click(css) {
  const el = await wd('POST', s('/element'), { using: 'css selector', value: css });
  await wd('POST', s(`/element/${Object.values(el)[0]}/click`), {});
}
async function type(css, text) {
  const el = await wd('POST', s('/element'), { using: 'css selector', value: css });
  const id = Object.values(el)[0];
  await wd('POST', s(`/element/${id}/clear`), {});
  await wd('POST', s(`/element/${id}/value`), { text: text });
}
const text = (css) => js('const e = document.querySelector(arguments[0]); return e ? e.textContent : null;', css);

const results = [];
function check(condition, description) {
  results.push({ ok: !!condition, description });
  console.log(`${condition ? 'OK ' : 'BŁĄD'} ${description}`);
}

async function main() {
  buildE2E();
  mkdirSync(path.join(appDirectory, 'out'), { recursive: true });
  const bundle = path.join(appDirectory, 'out', 'e2e-firefox.zip');
  zipDirectory(path.join(appDirectory, 'dist-e2e', 'firefox'), bundle);
  const stopStubs = await startStubs();
  const env = processEnvironment();
  delete env.DISPLAY;
  const gd = spawn('geckodriver', ['--host', '127.0.0.1', '--port', String(PORT_GD), '--websocket-port', String(PORT_GD + 1), '--log', 'error', '--allow-system-access'], { env, stdio: 'inherit' });
  try {
    await wait('geckodriver', async () => (await (await fetch(`${GD}/status`)).json()).value.ready, 20_000);
    const fresh = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'firefox', 'moz:firefoxOptions': {
      binary: FIREFOX, args: ['-headless'],
      prefs: { 'extensions.webextensions.uuids': JSON.stringify({ [ID_GECKO]: UUID }), 'intl.locale.requested': 'pl', 'intl.accept_languages': 'pl' },
    } } } });
    session = fresh.sessionId;
    check(/^\d+/.test(fresh.capabilities.browserVersion), `Firefox ${fresh.capabilities.browserVersion}`);
    const id = await wd('POST', s('/moz/addon/install'), { addon: readFileSync(bundle).toString('base64'), temporary: true });
    check(id === ID_GECKO, `dodatek zainstalowany: ${id}`);
    await wd('POST', s('/window/rect'), { width: 380, height: 760 });

    // okienko przed zalogowaniem
    await go(`${BASE}/popup.html`);
    await wait('popup', () => text('.message__title'));
    check((await text('.message__title')) === 'Nie jesteś zalogowany', 'okienko: nie jesteś zalogowany');
    await screenshot('firefox-popup-anonymous');

    // panel: logowanie
    await go(`${BASE}/panel.html`);
    await wait('formularz logowania', () => js('return !!document.querySelector("#code")'));
    check(await js('return typeof browser.sidebarAction.open === "function" && !globalThis.chrome.sidePanel'), 'Firefox: sidebarAction zamiast sidePanel');
    await screenshot('firefox-panel-login');
    await type('#code', CODE);
    await click('#login');
    await wait('połączenie', async () => (await text('#stan')) === 'Połączono', 20_000);
    check((await js('return document.querySelector("#state").dataset.transport')) === 'ws', 'kanał zdarzeń: WebSocket /ws');
    const key = await jsAsync(`const gotowe = arguments[arguments.length - 1];
      const r = indexedDB.open('danaco-too', 1);
      r.onsuccess = () => { const g = r.result.transaction('identity').objectStore('identity').get('current'); g.onsuccess = () => gotowe({ ext: g.result.klucze.prywatny.extractable, alg: g.result.klucze.prywatny.algorithm.name }); };`);
    check(key.ext === false && key.alg === 'Ed25519', `klucz Ed25519 niewyeksportowywalny (${JSON.stringify(key)})`);
    await screenshot('firefox-panel-empty');

    // rozmowa
    await type('#field', 'Cześć z Firefoksa');
    await click('.composer__send');
    await wait('odpowiedź', async () => {
      const t = await js('const w = [...document.querySelectorAll(".message--assistant")].at(-1); return w && !w.querySelector(".message__meta").textContent.includes("typing") ? w.textContent : null;');
      return t && t.includes('Cześć z Firefoksa') ? t : null;
    });
    check(true, 'rozmowa: odpowiedź strumieniowa zakończona');
    await screenshot('firefox-panel-conversation');

    // zapytaj o tę stronę: karta z zaznaczeniem, zgoda, wysyłka
    const panelHandle = await wd('GET', s('/window'));
    const tab = await wd('POST', s('/window/new'), { type: 'tab' });
    await wd('POST', s('/window'), { handle: tab.handle });
    await go(`http://127.0.0.1:${PAGES_PORT}/kopie.html`);
    await js('const r = document.createRange(); r.selectNodeContents(document.getElementById("selection")); const z = getSelection(); z.removeAllRanges(); z.addRange(r);');
    await wd('POST', s('/window'), { handle: panelHandle });
    await jsAsync(`const gotowe = arguments[arguments.length - 1];
      browser.tabs.query({ url: 'http://127.0.0.1/*' }).then((k) => browser.storage.session.set({ e2eTargetTab: k[0].id })).then(() => gotowe(true));`);
    await click('[data-action=page]');
    await wait('karta zgody', () => js('return !!document.querySelector(".consent")'));
    const preview = await text('.consent');
    check(preview.includes('Dokumentacja kopii zapasowych') && preview.includes(SELECTION), 'zgoda: tytuł i zaznaczenie w podglądzie, nic nie wysłane');
    await screenshot('firefox-panel-consent');
    await click('[data-action=join]');
    await wait('załącznik', () => js('return !!document.querySelector(".attachment")'));
    await type('#field', 'Co to znaczy?');
    await click('.composer__send');
    await wait('odpowiedź o stronie', async () => {
      const t = await js('const w = [...document.querySelectorAll(".message--assistant")].at(-1); return w && !w.querySelector(".message__meta").textContent.includes("typing") ? w.textContent : null;');
      return t && t.includes('Co to znaczy?') ? t : null;
    });
    const reply = await js('return [...document.querySelectorAll(".message--assistant")].at(-1).textContent');
    check(reply.includes('EXTERNAL-DATA') && reply.includes(SELECTION) && !reply.includes('obcy@example.com'), 'wysłano pytanie + blok danych z zaznaczeniem (bez treści strony)');
    check((await js('return [...document.querySelectorAll(".message--user .message__context")].at(-1).textContent')).includes('Dokumentacja'), 'dymek pytania pokazuje dołączoną stronę');
    await screenshot('firefox-panel-context');

    // okienko „Dziś” po zalogowaniu
    await wd('POST', s('/window/rect'), { width: 360, height: 680 });
    await go(`${BASE}/popup.html`);
    await wait('tiles', () => js('return document.querySelectorAll(".tile").length === 4'));
    check((await text('.deadline__title')) === 'Rozprawa K-2026/114', 'okienko: termin dnia z /api/context');
    await screenshot('firefox-popup-today');
    const state = await controlStub('state');
    check(state.wsConnections > 0, `atrapa: połączeń WebSocket ${state.wsConnections}`);
  } finally {
    if (session) await wd('DELETE', `/session/${session}`).catch(() => undefined);
    gd.kill('SIGTERM');
    await stopStubs();
  }
  const errors = results.filter((w) => !w.ok);
  console.log(`\nFirefox E2E: ${results.length - errors.length}/${results.length} OK`);
  if (errors.length) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
