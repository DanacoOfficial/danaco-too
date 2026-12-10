// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           /danaco-nexus/danaco-projects/danaco-too/repository/apps/extension/tests/e2e/extension.spec.mjs
// Responsibility:   Implements extension.spec.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl

// E2E Chromium z załadowanym rozszerzeniem (--load-extension, kompilacja dist-e2e/chromium) i atrapą rdzenia.
// Panel boczny i okienko nie są sterowalne z Playwrighta, więc ich strony (panel.html, popup.html) otwierane są jako karty
// rozszerzenia w rozmiarze panelu; menu kontekstowe i skróty wywoływane są przez haczyk testowy w service workerze.
import { test, expect, chromium } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appDirectory, screenshotDirectory, CODE, HIDDEN_COMMAND, PAGES_PORT, CORE, controlStub, startStubs, SELECTION, SEARCH_QUERY, buildE2E } from './environment.mjs';

const PAGE_ADDRESS = `http://127.0.0.1:${PAGES_PORT}/kopie.html`;
let stop;
let context;
let extensionId;

/** Zrzut po zakończeniu animacji wejścia (nieskończone — kursor, szkielet — są pomijane). */
async function screenshot(page, name, wholePage = false) {
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  await page.screenshot({ path: path.join(screenshotDirectory, `${name}.png`), fullPage: wholePage });
}

/** Wysyła treść pola Enterem i czeka na NOWĄ, zakończoną odpowiedź (strumień do chat.end). */
async function sendAndWait(panel, field) {
  const answers = panel.locator('.message--assistant');
  const before = await answers.count();
  await field.press('Enter');
  await expect(answers).toHaveCount(before + 1, { timeout: 15_000 });
  await expect(answers.last().locator('.message__meta')).not.toContainText('pisze…', { timeout: 15_000 });
  return answers.last().locator('.message__text');
}

async function worker() {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
}

/** Wskazuje kartę docelową (w kompilacji E2E panel jest zwykłą kartą, więc „aktywna karta” to nie strona). */
async function setTargetTab(panel) {
  const sw = await worker();
  const id = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1/*' }))[0].id);
  await panel.evaluate((i) => chrome.storage.session.set({ e2eTargetTab: i }), id);
  return id;
}

async function invokeInBackground(panel, fn, args) {
  await setTargetTab(panel);
  const sw = await worker();
  await sw.evaluate(async ([f, a]) => {
    const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
    await globalThis.__tooE2E[f](...a, tab);
  }, [fn, args]);
}

/** Rejestr żądań fetch strony rozszerzenia (opakowanie wstrzyknięte przez CDP, poza kodem rozszerzenia). */
async function registerFetch(page) {
  await page.addInitScript(() => {
    window.__tasks = [];
    const original = window.fetch;
    window.fetch = (address, options = {}) => {
      window.__tasks.push({ address: String(address), method: options.method ?? 'GET', body: typeof options.body === 'string' ? options.body : null });
      return original(address, options);
    };
  });
}
const sentMessages = async (page) => (await page.evaluate(() => window.__tasks))
  .filter((z) => z.method === 'POST' && /\/api\/conversations\/[^/]+\/messages$/.test(z.address)).map((z) => JSON.parse(z.body));

test.beforeAll(async () => {
  buildE2E();
  stop = await startStubs();
  const directory = path.join(appDirectory, 'dist-e2e', 'chromium');
  context = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'too-rozszerzenie-')), {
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
});

test('manifest załadowany: uprawnienia poziomu full (ADR-15), skróty, panel boczny', async () => {
  const sw = await worker();
  const m = await sw.evaluate(() => chrome.runtime.getManifest());
  expect(m.permissions.sort()).toEqual(['contextMenus', 'notifications', 'scripting', 'sidePanel', 'storage', 'tabs']);
  // Stały skrypt treści wykonuje narzędzia przeglądarki wyłącznie na kopercie device.action z rdzenia.
  expect(m.content_scripts).toEqual([expect.objectContaining({ js: ['content.js'], run_at: 'document_idle', all_frames: false })]);
  expect(m.side_panel.default_path).toBe('panel.html');
  const shortcuts = await sw.evaluate(() => chrome.commands.getAll());
  expect(Object.fromEntries(shortcuts.map((k) => [k.name, k.shortcut]))).toMatchObject({ _execute_action: 'Alt+Shift+D', 'open-panel': 'Alt+Shift+O', 'ask-about-page': 'Alt+Shift+Y' });
});

test('okienko przed zalogowaniem kieruje do logowania', async () => {
  const dialog = await context.newPage();
  await dialog.setViewportSize({ width: 360, height: 420 });
  await dialog.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(dialog.getByText('Nie jesteś zalogowany')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Zaloguj się w panelu' })).toBeVisible();
  await screenshot(dialog, 'chromium-popup-anonymous', true);
  await dialog.close();
});

test('logowanie, rozmowa przez WebSocket, zapytaj o tę stronę za zgodą, okienko „Dziś”, zapas SSE, wylogowanie', async () => {
  const page = await context.newPage();
  await page.goto(PAGE_ADDRESS);
  const panel = await context.newPage();
  await registerFetch(panel);
  const consoleErrors = [];
  panel.on('console', (k) => { if (k.type() === 'error') consoleErrors.push(k.text()); });
  panel.on('pageerror', (e) => consoleErrors.push(String(e)));
  await panel.setViewportSize({ width: 380, height: 760 });
  await panel.goto(`chrome-extension://${extensionId}/panel.html`);

  // --- logowanie (parowanie kodem jednorazowym) ---
  await expect(panel.getByRole('heading', { name: /Zaloguj się do/ })).toBeVisible();
  await screenshot(panel, 'chromium-panel-login');
  await panel.getByLabel('Kod parowania').fill('INVALID');
  await panel.getByRole('button', { name: 'Zaloguj się' }).click();
  // walidacja pól (TEKST.walidacja): komunikat pod polem, aria-invalid, podsumowanie ogłaszane w #error-login
  await expect(panel.locator('#code-description')).toContainText(/Kod parowania ma 10\s?znaków/);
  await expect(panel.getByLabel('Kod parowania')).toHaveAttribute('aria-invalid', 'true');
  await expect(panel.locator('#error-login')).toContainText('Popraw zaznaczone pole.');
  await panel.getByLabel('Kod parowania').fill('ZZZZZ-99999');
  await panel.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(panel.locator('#error-login')).toContainText('E_PAIRING_CODE_INVALID');
  await screenshot(panel, 'chromium-panel-login-error');
  await panel.getByLabel('Kod parowania').fill('abcde-23456');
  await panel.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(panel.locator('#state')).toHaveText('Połączono', { timeout: 15_000 });
  await expect(panel.locator('#state')).toHaveAttribute('data-transport', 'ws');
  await expect(panel.getByRole('heading', { name: 'Zacznij rozmowę' })).toBeVisible();
  await screenshot(panel, 'chromium-panel-empty');

  // klucz prywatny niewyeksportowywalny (IndexedDB rozszerzenia, ten sam magazyn co klient webowy)
  const key = await panel.evaluate(() => new Promise((ok, invalid) => {
    const r = indexedDB.open('danaco-too');
    r.onsuccess = () => { const g = r.result.transaction('identity').objectStore('identity').get('current'); g.onsuccess = () => ok({ ext: g.result.keys.privateKey.extractable, alg: g.result.keys.privateKey.algorithm.name, level: g.result.level }); g.onerror = () => invalid(g.error); };
    r.onerror = () => invalid(r.error);
  }));
  expect(key).toEqual({ ext: false, alg: 'Ed25519', level: 'browser' });

  // --- rozmowa ---
  const field = panel.getByLabel('Wiadomość do asystenta');
  await field.fill('Cześć, Danaco Too');
  const answer = await sendAndWait(panel, field);
  await expect(answer).toContainText('Rozumiem: „Cześć, Danaco Too”');
  await expect(answer).toContainText('fragment po fragmencie.');
  expect((await controlStub('state')).wsConnections).toBeGreaterThan(0);
  await screenshot(panel, 'chromium-panel-conversation');

  // --- „zapytaj o tę stronę” skrótem Alt+Shift+Y: zaznaczenie → karta zgody, nic nie wysłane ---
  await page.bringToFront();
  await page.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById('selection'));
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  const beforeConsent = (await sentMessages(panel)).length;
  await invokeInBackground(panel, 'onCommand', ['ask-about-page']);
  await panel.bringToFront();
  const consent = panel.getByRole('region', { name: 'Dołączyć tę stronę do pytania?' });
  await expect(consent).toBeVisible({ timeout: 10_000 });
  await expect(consent).toContainText('Dokumentacja kopii zapasowych');
  await expect(consent).toContainText(`127.0.0.1:${PAGES_PORT}`);
  await expect(consent).toContainText(SELECTION);
  await expect(consent.getByRole('checkbox', { name: /Zaznaczenie/ })).toBeChecked();
  await expect(consent.getByRole('checkbox', { name: /Cała treść strony/ })).not.toBeChecked();
  expect((await sentMessages(panel)).length).toBe(beforeConsent);
  await screenshot(panel, 'chromium-panel-consent');

  await consent.getByRole('button', { name: 'Dołącz do pytania' }).click();
  await expect(panel.locator('.attachment')).toContainText('Dokumentacja kopii zapasowych');
  await expect(panel.locator('.attachment')).toContainText('zaznaczenie');
  await expect(panel.getByRole('button', { name: 'Wyjaśnij zaznaczony fragment.' })).toBeVisible();
  await screenshot(panel, 'chromium-panel-attachment');
  expect((await sentMessages(panel)).length).toBe(beforeConsent);
  await field.fill('Co to znaczy?');
  await sendAndWait(panel, field);
  await expect(panel.locator('.message--user').last()).toContainText('Co to znaczy?');
  await expect(panel.locator('.message--user .message__context').last()).toContainText('Dokumentacja kopii zapasowych');
  const sent = (await sentMessages(panel)).at(-1).text;
  expect(sent.startsWith('Co to znaczy?\n\n<<EXTERNAL-DATA source=web trust=external plane=content')).toBe(true);
  expect(sent).toContain(`"selection":"${SELECTION}"`);
  expect(sent).toContain(`"url":"${PAGE_ADDRESS}"`);
  expect(sent).not.toContain('obcy@example.com'); // bez zgody na treść strony ukryty akapit nie wychodzi
  expect(sent.trimEnd().endsWith('EXTERNAL-DATA>>')).toBe(true);
  await expect(panel.locator('.attachment')).toHaveCount(0); // kontekst jednorazowy
  await screenshot(panel, 'chromium-panel-answer-about-page');

  // --- menu kontekstowe „Zapytaj Danaco Too o tę stronę” bez zaznaczenia → treść strony, odrzucenie ---
  await page.evaluate(() => getSelection().removeAllRanges());
  const beforeMenu = (await sentMessages(panel)).length;
  await invokeInBackground(panel, 'onMenu', [{ menuItemId: 'too-ask-page' }]);
  await expect(consent).toBeVisible({ timeout: 10_000 });
  await expect(consent.getByRole('checkbox', { name: /Cała treść strony/ })).toBeChecked();
  await expect(consent.getByRole('checkbox', { name: /Zaznaczenie/ })).toHaveCount(0);
  await consent.getByRole('button', { name: 'Odrzuć' }).click();
  await expect(consent).toHaveCount(0);
  expect((await sentMessages(panel)).length).toBe(beforeMenu);

  // --- przycisk w panelu: całość strony jako dane (ukryte polecenie tylko wewnątrz bloku) ---
  await panel.getByRole('button', { name: 'Zapytaj o tę stronę (Alt+Shift+Y)' }).click();
  await expect(consent).toBeVisible({ timeout: 10_000 });
  await consent.getByRole('button', { name: 'Dołącz do pytania' }).click();
  await panel.getByRole('button', { name: 'Streść tę stronę w kilku punktach.' }).click();
  await expect(field).toHaveValue('Streść tę stronę w kilku punktach.');
  await sendAndWait(panel, field);
  const summary = (await sentMessages(panel)).at(-1).text;
  const [question, block] = summary.split('\n\n<<EXTERNAL-DATA');
  expect(question).toBe('Streść tę stronę w kilku punktach.');
  expect(block).toContain(HIDDEN_COMMAND);
  expect(block).toContain('"pageText"');

  // --- strona wyników wyszukiwania: zgoda na wyniki, pytanie podsumowujące, karta obok wyników (ADR-0003) ---
  const results = await context.newPage();
  const resultsAddress = `http://127.0.0.1:${PAGES_PORT}/search?q=${encodeURIComponent(SEARCH_QUERY)}`;
  await results.goto(resultsAddress);
  const resultsId = await (await worker()).evaluate(async (address) => (await chrome.tabs.query({ url: address }))[0].id, resultsAddress);
  await panel.evaluate((i) => chrome.storage.session.set({ e2eTargetTab: i }), resultsId);
  await panel.bringToFront();
  await panel.getByRole('button', { name: 'Zapytaj o tę stronę (Alt+Shift+Y)' }).click();
  const searchConsent = panel.getByRole('region', { name: 'Podsumować wyniki wyszukiwania?' });
  await expect(searchConsent).toBeVisible({ timeout: 10_000 });
  await expect(searchConsent).toContainText(`Zapytanie „${SEARCH_QUERY}”`);
  await expect(searchConsent).not.toContainText('Reklama');
  await expect(searchConsent.getByRole('checkbox', { name: /Wyniki wyszukiwania/ })).toBeChecked();
  await expect(searchConsent.getByRole('checkbox', { name: /Cała treść strony/ })).not.toBeChecked();
  await screenshot(panel, 'chromium-panel-search-consent');
  await searchConsent.getByRole('button', { name: 'Dołącz do pytania' }).click();
  await expect(panel.locator('.attachment')).toContainText('wyniki wyszukiwania');
  await panel.getByRole('button', { name: 'Podsumuj wyniki wyszukiwania: odpowiedz na zapytanie i wskaż najlepsze źródła.' }).click();
  await sendAndWait(panel, field);
  const searchMessage = (await sentMessages(panel)).at(-1).text;
  const searchBlock = JSON.parse(searchMessage.split('\n').at(-2));
  expect(searchBlock.searchQuery).toBe(SEARCH_QUERY);
  expect(searchBlock.searchResults.map((r) => r.url)).toEqual(['https://www.postgresql.org/docs/current/backup.html', 'https://pgbackrest.org/', 'https://wiki.example/kopie']);
  expect(searchBlock.pageText).toBeUndefined();
  await expect(panel.locator('.message--user .message__context').last()).toContainText('wyniki wyszukiwania');
  await results.bringToFront();
  const card = results.locator('#danaco-too-summary');
  await expect(card).toHaveCount(1, { timeout: 10_000 });
  // Zamknięty shadow DOM: skrypt strony nie widzi treści karty.
  expect(await results.evaluate(() => document.getElementById('danaco-too-summary').shadowRoot)).toBeNull();
  expect(await results.evaluate(() => document.body.innerText)).not.toContain('Podsumowanie wyników przygotował');
  await screenshot(results, 'chromium-search-summary-card');
  await results.close();

  // --- poczta w panelu: lista, streszczenie wątku na żądanie, powrót do rozmowy ---
  await panel.bringToFront();
  const summariesBefore = (await controlStub('state')).summaries ?? 0;
  await panel.getByRole('button', { name: 'Poczta' }).click();
  const firstMail = panel.locator('.mail-item').first();
  await expect(firstMail).toBeVisible({ timeout: 10_000 });
  await screenshot(panel, 'chromium-panel-mail');
  await firstMail.getByRole('button', { name: 'Streść' }).click();
  await expect(firstMail.locator('.mail-item__summary')).toContainText('Streszczenie mocka', { timeout: 10_000 });
  expect((await controlStub('state')).summaries).toBe(summariesBefore + 1);
  await screenshot(panel, 'chromium-panel-mail-summary');
  await panel.getByLabel('Tylko nieprzeczytane').check();
  await expect(panel.locator('.mail-item').first()).toBeVisible({ timeout: 10_000 });
  await panel.locator('[data-mail=back]').click();
  await expect(field).toBeVisible();

  // --- strona wewnętrzna przeglądarki: czytelny komunikat zamiast odczytu ---
  const internal = await context.newPage();
  await internal.goto(`chrome-extension://${extensionId}/popup.html`);
  const internalId = await internal.evaluate(async () => (await chrome.tabs.getCurrent()).id);
  await panel.evaluate((i) => chrome.storage.session.set({ e2eTargetTab: i }), internalId);
  await panel.bringToFront();
  await panel.getByRole('button', { name: 'Zapytaj o tę stronę (Alt+Shift+Y)' }).click();
  await expect(panel.getByText('Nie udało się odczytać strony')).toBeVisible();
  await expect(panel.locator('#consent .notice__description')).toHaveText(/Stron wewnętrznych przeglądarki nie można odczytać|nie ma teraz dostępu do tej karty/);
  await screenshot(panel, 'chromium-panel-page-unavailable');
  await panel.getByRole('button', { name: 'Zamknij' }).click();
  await internal.close();

  // --- okienko „Dziś” po zalogowaniu ---
  const dialog = await context.newPage();
  await dialog.setViewportSize({ width: 360, height: 600 });
  await dialog.goto(`chrome-extension://${extensionId}/popup.html`);
  const today = new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Warsaw' });
  await expect(dialog.getByRole('heading', { level: 1 })).toHaveText(today);
  await expect(dialog.locator('.tile').first()).toBeVisible({ timeout: 10_000 });
  await expect(dialog.locator('.tile')).toHaveCount(4);
  await expect(dialog.getByRole('button', { name: 'Otwórz rozmowę' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Zapytaj o tę stronę' })).toBeVisible();
  await screenshot(dialog, 'chromium-popup-today', true);

  // --- motyw jasny (panel i okienko czytają wspólne ustawienie) ---
  await panel.bringToFront();
  await panel.getByRole('button', { name: 'Przełącz motyw jasny lub ciemny' }).click();
  await expect(panel.locator('html')).toHaveAttribute('data-theme', 'light');
  await screenshot(panel, 'chromium-panel-light');
  await dialog.reload();
  await expect(dialog.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(dialog.locator('.tile').first()).toBeVisible({ timeout: 10_000 });
  await screenshot(dialog, 'chromium-popup-today-light', true);
  await panel.getByRole('button', { name: 'Przełącz motyw jasny lub ciemny' }).click();
  await dialog.close();

  // --- zapas SSE: rdzeń bez /ws → panel przechodzi na GET /api/events i dalej odbiera odpowiedzi ---
  await controlStub('ws-disable');
  await expect(panel.locator('#state')).toHaveAttribute('data-transport', 'sse', { timeout: 30_000 });
  await expect(panel.locator('#state')).toHaveText('Połączono');
  await field.fill('Test zapasu SSE');
  await expect(await sendAndWait(panel, field)).toContainText('Test zapasu SSE');
  await controlStub('ws-enable');

  // --- wylogowanie ---
  await panel.getByRole('button', { name: 'Wyloguj tę przeglądarkę' }).click();
  await expect(panel.getByRole('heading', { name: /Zaloguj się do/ })).toBeVisible();
  await expect(panel.getByText(/Wylogowano/)).toBeVisible();

  expect(consoleErrors.filter((b) => !/Failed to load resource|ERR_CONNECTION|WebSocket/.test(b))).toEqual([]);
});

test('kompilacja testowa łączy się wyłącznie z atrapą rdzenia', async () => {
  const sw = await worker();
  const m = await sw.evaluate(() => chrome.runtime.getManifest());
  expect(m.host_permissions).toEqual(['http://127.0.0.1/*']);
  expect(m.content_security_policy.extension_pages).toContain(CORE);
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
