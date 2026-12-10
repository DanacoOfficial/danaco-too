// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           tests/e2e/windows/driver.mjs
// Responsibility:   Drives the Windows client interface over the WebView2 debugging protocol.
// Dependencies:     playwright-core
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Sterownik działa w maszynie `windows`: łączy się z WebView2 aplikacji przez port debugowania (polityka WebView2
// AdditionalBrowserArguments z --remote-debugging-port) i wykonuje jedno polecenie. Wynik to jeden wiersz JSON.
//   node driver.mjs register <kod> <nazwa> [autostart] [toolbox]   parowanie z opcjami pierwszego uruchomienia
//   node driver.mjs send <tekst>               wiadomość w rozmowie okna głównego
//   node driver.mjs wait-text <tekst> <ms>     czekanie na tekst w oknie głównym
//   node driver.mjs texts                      widoczny tekst okna głównego
//   node driver.mjs pages                      strony WebView2 aplikacji (okno główne, przybornik, pomocnik)
//   node driver.mjs helper <działanie> <ms>    pomocnik przy kursorze: zaznaczenie, działanie i czas do wyniku
import { chromium } from 'playwright-core';

const PORT = Number(process.env.TOO_E2E_CDP_PORT ?? 9222);
const [command, ...args] = process.argv.slice(2);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function findPage(browser, test, description, limitMs = 60_000) {
  const end = Date.now() + limitMs;
  while (Date.now() < end) {
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        if (await test(page)) return page;
      }
    }
    await pause(500);
  }
  throw new Error(`brak strony WebView2: ${description}`);
}

// Okno główne ma ekran parowania albo układ aplikacji; okna przybornika i pomocnika ich nie mają.
const mainPage = (browser) => findPage(browser, async (p) => (await p.locator('#form-pairing, .app-side, .app-bottom').count().catch(() => 0)) > 0, 'okno główne');
const helperPage = (browser, limitMs) => findPage(browser, async (p) => p.url().includes('assistant.html'), 'pomocnik (assistant.html)', limitMs);

async function register(page, code, name, options) {
  await page.fill('#code', code);
  await page.fill('#name', name);
  for (const option of ['autostart', 'toolbox']) {
    if (options.includes(option)) await page.check(`#first-${option}`);
  }
  await page.click('#button-pairing');
  // Utworzenie klucza bez Windows Hello wymaga natywnego potwierdzenia, które zatwierdza `desktop.ps1 confirm`.
  await page.waitForSelector('.app-side, .app-bottom, #error-pairing .too-notice--error', { timeout: 120_000 });
  const paired = (await page.locator('.app-side, .app-bottom').count()) > 0;
  const error = paired ? '' : (await page.locator('#error-pairing').innerText()).trim();
  if (paired) await page.waitForSelector('text=Połączono', { timeout: 60_000 });
  return { paired, error };
}

async function helper(browser, action, limitMs) {
  const page = await helperPage(browser, limitMs);
  await page.waitForSelector('[data-testid=helper-selection]');
  const selection = (await page.locator('[data-testid=helper-selection]').innerText()).trim();
  const position = await page.evaluate(() => ({ x: window.screenX, y: window.screenY, width: window.outerWidth, height: window.outerHeight, ratio: window.devicePixelRatio }));
  const started = Date.now();
  await page.click(`[data-testid=helper-${action}]`);
  await page.waitForFunction(() => (document.getElementById('too-helper-result')?.innerText ?? '').trim().length > 0, null, { timeout: limitMs });
  // Wynik jest gotowy, gdy tekst przestaje rosnąć: odpowiedź przychodzi strumieniem.
  let last = '';
  for (let i = 0; i < 40; i++) {
    const now = (await page.locator('#too-helper-result').innerText()).trim();
    if (now === last && now) break;
    last = now;
    await pause(150);
  }
  const error = (await page.locator('#too-helper-error').innerText().catch(() => '')).trim();
  return { selection, position, result: last, error, firstResultMs: Date.now() - started };
}

const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
try {
  let result = {};
  if (command === 'register') {
    result = await register(await mainPage(browser), args[0], args[1] ?? 'Windows E2E', args.slice(2));
  } else if (command === 'send') {
    const page = await mainPage(browser);
    await page.fill('#field', args[0]);
    await page.press('#field', 'Enter');
    result = { sent: true };
  } else if (command === 'wait-text') {
    const page = await mainPage(browser);
    await page.waitForFunction((t) => document.body.innerText.includes(t), args[0], { timeout: Number(args[1] ?? 15_000) });
    result = { found: true };
  } else if (command === 'texts') {
    result = { text: await (await mainPage(browser)).locator('body').innerText() };
  } else if (command === 'pages') {
    const pages = browser.contexts().flatMap((c) => c.pages());
    result = { pages: await Promise.all(pages.map(async (p) => ({ url: p.url(), title: await p.title().catch(() => '') }))) };
  } else if (command === 'helper') {
    result = await helper(browser, args[0] ?? 'translate', Number(args[1] ?? 30_000));
  } else {
    throw new Error(`nieznane polecenie: ${command}`);
  }
  console.log(JSON.stringify(result));
} catch (e) {
  console.log(JSON.stringify({ error: String(e?.message ?? e) }));
  process.exitCode = 1;
} finally {
  // Rozłączenie z CDP nie zamyka aplikacji (connectOverCDP nie jest właścicielem przeglądarki).
  await browser.close().catch(() => undefined);
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
