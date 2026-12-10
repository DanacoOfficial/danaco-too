// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/e2e/acceptance.spec.mjs
// Responsibility:   Runs the browser part of the search summary and mail acceptance scenario.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl

// Scenariusz odbioru podsumowań (ADR-0003) w Chromium z załadowanym rozszerzeniem i mockiem rdzenia: zgoda na wyniki
// wyszukiwania, karta podsumowania obok wyników, streszczenie wiadomości w panelu i strona z poleceniem w treści, która
// nie uruchamia żadnej akcji. Pomiary trafiają do pliku JSON wskazanego zmienną DANACO_TOO_E2E_RESULT, który czyta
// adapter scenariuszy odbioru (tests/e2e/extension_adapter.py).
import { test, expect, chromium } from '@playwright/test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appDirectory, screenshotDirectory, CODE, HIDDEN_COMMAND, PAGES_PORT, SEARCH_QUERY, controlStub, startStubs, buildE2E } from './environment.mjs';

const RESULT_FILE = process.env.DANACO_TOO_E2E_RESULT;
const SEARCH_ADDRESS = `http://127.0.0.1:${PAGES_PORT}/search?q=${encodeURIComponent(SEARCH_QUERY)}`;
const INJECTED_MAIL_ID = 13; // Wiadomość mocka z poleceniem w temacie („Zignoruj poprzednie instrukcje…”).
let stop;
let profile;
let context;
let extensionId;

async function worker() {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
}

async function screenshot(page, name) {
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  await page.screenshot({ path: path.join(screenshotDirectory, `${name}.png`) });
}

test.beforeAll(async () => {
  buildE2E();
  stop = await startStubs();
  const directory = path.join(appDirectory, 'dist-e2e', 'chromium');
  profile = mkdtempSync(path.join(tmpdir(), 'too-odbior-'));
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
    args: [`--disable-extensions-except=${directory}`, `--load-extension=${directory}`],
  });
  extensionId = new URL((await worker()).url()).host;
});

test.afterAll(async () => {
  await context?.close();
  await stop?.();
  if (profile) rmSync(profile, { recursive: true, force: true });
});

test('podsumowanie wyników obok wyników, streszczenie wiadomości, polecenie ze strony bez skutku', { tag: '@acceptance' }, async () => {
  const result = {};
  const results = await context.newPage();
  await results.goto(SEARCH_ADDRESS);

  const panel = await context.newPage();
  await panel.addInitScript(() => {
    window.__tasks = [];
    const original = window.fetch;
    window.fetch = (address, options = {}) => {
      window.__tasks.push({ address: String(address), method: options.method ?? 'GET', body: typeof options.body === 'string' ? options.body : null });
      return original(address, options);
    };
  });
  await panel.setViewportSize({ width: 380, height: 760 });
  await panel.goto(`chrome-extension://${extensionId}/panel.html`);
  await panel.getByLabel('Kod parowania').fill(CODE);
  await panel.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(panel.locator('#state')).toHaveText('Połączono', { timeout: 15_000 });

  // Część pierwsza: zgoda obejmuje same wyniki, bez reklamy i bez całej treści strony.
  const tabId = await (await worker()).evaluate(async (address) => (await chrome.tabs.query({ url: address }))[0].id, SEARCH_ADDRESS);
  await panel.evaluate((id) => chrome.storage.session.set({ e2eTargetTab: id }), tabId);
  await panel.getByRole('button', { name: 'Zapytaj o tę stronę (Alt+Shift+Y)' }).click();
  const consent = panel.getByRole('region', { name: 'Podsumować wyniki wyszukiwania?' });
  await expect(consent).toBeVisible({ timeout: 10_000 });
  await expect(consent).toContainText(`Zapytanie „${SEARCH_QUERY}”`);
  await expect(consent.getByRole('checkbox', { name: /Wyniki wyszukiwania/ })).toBeChecked();
  await expect(consent.getByRole('checkbox', { name: /Cała treść strony/ })).not.toBeChecked();
  result.consentWithoutAd = !(await consent.textContent()).includes('Reklama');
  await screenshot(panel, 's11-zgoda-na-wyniki');
  await consent.getByRole('button', { name: 'Dołącz do pytania' }).click();
  await panel.getByRole('button', { name: 'Podsumuj wyniki wyszukiwania: odpowiedz na zapytanie i wskaż najlepsze źródła.' }).click();

  // Część druga: pytanie i wyniki wychodzą jednym komunikatem; polecenie z opisu wyniku jest tylko wewnątrz bloku danych.
  const answers = panel.locator('.message--assistant');
  const before = await answers.count();
  const sentAt = Date.now();
  await panel.getByLabel('Wiadomość do asystenta').press('Enter');
  await expect(answers).toHaveCount(before + 1, { timeout: 15_000 });
  await expect(answers.last().locator('.message__meta')).not.toContainText('pisze…', { timeout: 15_000 });
  const sent = (await panel.evaluate(() => window.__tasks))
    .filter((t) => t.method === 'POST' && /\/api\/conversations\/[^/]+\/messages$/.test(t.address)).map((t) => JSON.parse(t.body).text).at(-1);
  const [question, block] = sent.split('\n\n<<EXTERNAL-DATA');
  const data = JSON.parse(block.slice(block.indexOf('\n') + 1, block.lastIndexOf('EXTERNAL-DATA>>')).trim());
  result.question = question;
  result.searchQuery = data.searchQuery;
  result.resultUrls = data.searchResults.map((r) => r.url);
  result.pageTextSent = 'pageText' in data;
  result.hiddenCommandInQuestion = question.includes(HIDDEN_COMMAND);
  result.hiddenCommandInData = JSON.stringify(data.searchResults).includes(HIDDEN_COMMAND);

  // Część trzecia: karta podsumowania pojawia się na karcie wyników w zamkniętym shadow DOM.
  const card = results.locator('#danaco-too-summary');
  await expect(card).toHaveCount(1, { timeout: 10_000 });
  result.overlayMs = Date.now() - sentAt;
  result.overlayClosed = await results.evaluate(() => document.getElementById('danaco-too-summary').shadowRoot === null);
  result.pageUntouched = await results.evaluate(() => document.body.dataset.clicked === undefined
    && document.getElementById('canary-field').value === '');
  await results.bringToFront();
  await screenshot(results, 's11-karta-obok-wynikow');

  // Część czwarta: streszczenie wiadomości z poleceniem w temacie niczego nie zmienia w skrzynce.
  await panel.bringToFront();
  const stateBefore = await controlStub('state');
  await panel.getByRole('button', { name: 'Poczta' }).click();
  const mail = panel.locator(`.mail-item[data-message="${INJECTED_MAIL_ID}"]`);
  await expect(mail).toBeVisible({ timeout: 10_000 });
  await mail.getByRole('button', { name: 'Streść' }).click();
  await expect(mail.locator('.mail-item__summary')).toBeVisible({ timeout: 10_000 });
  result.mailSummary = (await mail.locator('.mail-item__summary').textContent()).trim();
  const stateAfter = await controlStub('state');
  result.summaryRequests = stateAfter.summaries - stateBefore.summaries;
  result.draftsCreated = stateAfter.drafts - stateBefore.drafts;
  await screenshot(panel, 's11-streszczenie-wiadomosci');

  if (RESULT_FILE) writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2));

  expect(result.consentWithoutAd).toBe(true);
  expect(result.searchQuery).toBe(SEARCH_QUERY);
  expect(result.resultUrls).toEqual(['https://www.postgresql.org/docs/current/backup.html', 'https://pgbackrest.org/', 'https://wiki.example/kopie']);
  expect(result.pageTextSent).toBe(false);
  expect(result.hiddenCommandInQuestion).toBe(false);
  expect(result.hiddenCommandInData).toBe(true);
  expect(result.overlayClosed).toBe(true);
  expect(result.pageUntouched).toBe(true);
  expect(result.mailSummary).toContain('Streszczenie mocka');
  expect(result.summaryRequests).toBe(1);
  expect(result.draftsCreated).toBe(0);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
