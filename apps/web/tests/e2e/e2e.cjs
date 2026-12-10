// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/e2e/e2e.cjs
// Responsibility:   Implements e2e.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// E2E klienta webowego (Playwright, Chromium): parowanie → rozmowa przez WebSocket → pamięć → kontekst → wiadomości → decyzje → dziennik →
// ustawienia → zapas SSE po utracie /ws → urządzenie pełne: Dostępy (dodawanie zablokowane bez natywnego potwierdzenia, sprawdź, odwołaj) → układ mobilny → offline.
// Środowisko: atrapa rdzenia (mock-server.mjs: prawdziwa weryfikacja podpisów Ed25519, wyzwanie WebSocket i potwierdzeń) + mock-core (zdrowie).
// Uruchomienie: node e2e.cjs <port> <katalog-wyników>
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helper.cjs');

const [port, results] = [process.argv[2] ?? '4599', process.argv[3] ?? '.'];
const steps = [];
async function step(name, work) {
  const start = Date.now();
  try {
    await work();
    steps.push({ name, result: 'ok', ms: Date.now() - start });
    console.log(`OK   ${name}`);
  } catch (e) {
    steps.push({ name, result: 'błąd', message: String(e && e.message ? e.message : e), ms: Date.now() - start });
    console.log(`FAIL ${name}: ${e && e.message ? e.message : e}`);
    throw e;
  }
}

(async () => {
  const server = await startServer({ dist: path.resolve(__dirname, '../../dist'), port });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1360, height: 820 }, locale: 'pl-PL' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // Ignorowane: odpowiedzi 4xx na zasoby (np. 403 sejfu dla poziomu browser) oraz celowo wywołany błąd uzgodnienia /ws w kroku zapasu SSE.
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket connection to/.test(m.text())) errors.push(m.text()); });
  const address = `http://127.0.0.1:${port}/`;
  const stub = async (action) => (await fetch(`${address}__stub/${action}`)).json();
  const screenshot = (name) => page.screenshot({ path: path.join(results, `zrzut-${name}.png`) }).catch(() => undefined);
  const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); };
  let exitCode = 0;
  try {
    await step('ekran parowania opisuje, skąd wziąć kod; polecenie serwera tylko w „Szczegóły”', async () => {
      await page.goto(`${address}app/`);
      await page.waitForSelector('#code');
      const text = await page.locator('.too-pairing').innerText();
      assert.match(text, /Jak uzyskać kod/);
      assert.equal(await page.getAttribute('[data-mode="first"]', 'aria-pressed'), 'true', 'nowe urządzenie: domyślnie „Pierwsze urządzenie”');
      assert.match(text, /Kod rejestracji/);
      await page.click('[data-mode="next"]');
      assert.match(await page.locator('.too-pairing').innerText(), /Ustawienia\s→\sUrządzenia/);
      assert.equal(await page.getAttribute('[data-mode="next"]', 'aria-pressed'), 'true');
      assert.doesNotMatch(text, /danaco_too|Ed25519|\brdze[nń]/);
      assert.match(await page.locator('.too-pairing').textContent(), /danaco_too\.admin pair/);
      await screenshot('00-pairing');
    });
    await step('system projektowy Too: tokeny --too-*, brak odwołań do cudzej rodziny, ciemny motyw domyślny', async () => {
      const data = await page.evaluate(() => {
        const s = getComputedStyle(document.documentElement);
        const all = [...document.styleSheets].flatMap((a) => { try { return [...a.cssRules].map((r) => r.cssText); } catch { return []; } }).join('\n');
        return { background: s.getPropertyValue('--too-background').trim(), accent: s.getPropertyValue('--too-accent').trim(), theme: document.documentElement.dataset.theme, nexus: /nexus/i.test((all + document.documentElement.outerHTML).replaceAll('--too-g-nexus', '')) };
      });
      assert.equal(data.theme, 'dark');
      assert.equal(data.background.toUpperCase(), '#0D0F17');
      assert.equal(data.accent.toUpperCase(), '#A298FE');
      assert.equal(data.nexus, false);
    });
    await step('walidacja: krótki kod i pusta nazwa — komunikaty pod polami, aria-invalid, ognisko na pierwszym polu', async () => {
      await page.fill('#code', 'ABC');
      await page.fill('#name', '');
      await page.click('#button-pairing');
      await page.waitForSelector('#code[aria-invalid=true]');
      assert.equal(await page.locator('#name').getAttribute('aria-invalid'), 'true');
      assert.match(await page.locator('#code-description').innerText(), /Kod parowania ma 10\s?znaków/);
      assert.match(await page.locator('#name-description').innerText(), /Uzupełnij to pole\./);
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'code');
      assert.equal(await page.locator('.app-side').count(), 0, 'bez żądania parowania');
      await page.fill('#code', 'ABCDE-23456');
      await page.fill('#name', 'Chrome · Linux');
      await page.locator('#name').blur();
      assert.equal(await page.locator('#code').getAttribute('aria-invalid'), null, 'błąd znika po poprawieniu');
      assert.match(await page.locator('#code-description').innerText(), /jednorazowy/, 'wraca opis pierwotny');
    });
    await step('ruch: przejście ekranu animowane, przy ograniczonym ruchu bez animacji', async () => {
      const count = () => page.evaluate(() => document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).length);
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition))
        .map((a) => a.finished.catch(() => null)))); // poprzedni krok: sygnały błędów pól jeszcze trwają
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.fill('#code', 'ABC');
      await page.click('#button-pairing');
      assert.equal(await count(), 0, 'reduced-motion: żadnej animacji WAAPI');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.fill('#code', 'AB');
      await page.click('#button-pairing');
      assert.ok(await count() >= 1, 'sygnał błędu pola animowany');
      await page.fill('#code', '');
    });
    await step('zły kod pokazuje błąd i nie loguje', async () => {
      await page.fill('#code', 'ZLYKOD0000');
      await page.click('#button-pairing');
      await page.waitForSelector('#error-pairing .too-notice--error');
      assert.match(await page.locator('#error-pairing').innerText(), /Kod jest błędny lub wygasł\.[\s\S]*Poproś o\s?nowy kod/);
      assert.equal(await page.locator('.app-side').count(), 0);
    });
    await step('poprawny kod paruje urządzenie (klucz Ed25519, podpis rejestracji), poziom browser', async () => {
      await page.fill('#code', 'ABCDE-23456');
      await page.click('#button-pairing');
      await page.waitForSelector('.app-side');
      await page.waitForSelector('text=Połączono');
    });
    await step('kanał główny to WebSocket (wyzwanie podpisane kluczem urządzenia), SSE nieużyte', async () => {
      await page.waitForSelector('#bar-state[data-transport=ws]');
      const state = await stub('state');
      assert.ok(state.wsConnections >= 1, `połączeń WebSocket: ${state.wsConnections}`);
      assert.equal(state.connectionsSse, 0);
    });
    await step('panel „Teraz” pokazuje wersję z mock-core', async () => {
      await page.waitForSelector('#panel-now :text("0.2.0")');
      await screenshot('01-conversation-empty');
    });
    await step('odpowiedź przychodzi strumieniowo przez WebSocket (fragmenty rosną)', async () => {
      await page.fill('#field', 'Dzień dobry');
      await page.press('#field', 'Enter');
      const reply = page.locator('.too-message--assistant .app-answer-text').last();
      await reply.waitFor();
      const length = new Set();
      for (let i = 0; i < 200; i++) {
        length.add((await reply.innerText()).length);
        if ((await reply.innerText()).includes('przesyłana strumieniem fragment po fragmencie.')) break;
        await page.waitForTimeout(15);
      }
      assert.ok(length.size >= 3, `oczekiwano kilku etapów odpowiedzi, było ${length.size}`);
      assert.match(await reply.innerText(), /Rozumiem: „Dzień dobry”/);
      await screenshot('02-conversation');
    });
    await step('po odświeżeniu tożsamość i historia rozmowy zostają, lista „Ostatnie rozmowy” w pasku bocznym', async () => {
      await page.reload();
      await page.waitForSelector('.app-side');
      await page.waitForSelector('.too-message--user:has-text("Dzień dobry")');
      await page.waitForSelector('#recent-conversations .app-conversation-item');
      assert.equal(await page.locator('#code').count(), 0);
    });
    await step('Kontekst: zdanie podsumowania, kafle, terminy i agenci z API rdzenia', async () => {
      await page.click('.app-side a[data-screen=context]');
      await page.waitForSelector('.app-sentence');
      assert.match(await page.locator('.app-sentence').innerText(), /Serwer działa \(wersja 0\.2\.0\)\..*Decyzje do podjęcia: 1\./s);
      assert.match(await page.locator('.too-tile:has-text("Nieprzeczytana poczta")').innerText(), /1/);
      assert.match(await page.locator('.too-tile:has-text("Koszt asystenta")').innerText(), /1,24 USD/);
      await page.waitForSelector('.app-deadline:has-text("Rozprawa K-2026/114")');
      await page.waitForSelector('text=Na żywo');
      await screenshot('03-context');
    });
    await step('Wiadomości: lista z poziomem autonomii, wiadomość z poleceniem jako dane, filtr, szkic i zatwierdzenie', async () => {
      await page.click('.app-side a[data-screen=messages]');
      await page.waitForSelector('.app-message');
      assert.equal(await page.locator('.app-message').count(), 3);
      assert.equal(await page.locator('.app-message--data').count(), 1);
      assert.match(await page.locator('.app-message--data').innerText(), /Polecenia zablokowane/);
      assert.match(await page.locator('.app-message[data-message="11"]').innerText(), /Poziom 1 · szkic/);
      await page.click('[data-label=important]');
      await page.waitForFunction(() => document.querySelectorAll('.app-message').length === 1);
      await page.click('[data-label=""]');
      await page.waitForFunction(() => document.querySelectorAll('.app-message').length === 3);
      await page.click('.app-message[data-message="11"]');
      // Streszczenie wątku: klient wysyła tylko numer wiadomości (POST /api/mail/11/summary), treść pobiera rdzeń.
      await page.click('[data-action=summarize]');
      await page.waitForSelector('#thread-summary:has-text("Streszczenie mocka")');
      assert.equal((await stub('state')).summaries, 1);
      await page.click('[data-action=draft]');
      await page.waitForSelector('#project:has-text("potwierdzam czwartek")');
      await screenshot('04-messages-draft');
      await page.click('[data-action=send]');
      await page.waitForSelector('.app-toast:has-text("zatwierdzona")');
      await page.waitForSelector('.app-queue:has-text("W kolejce")');
      await page.click('.app-message[data-message="13"]');
      await page.waitForSelector('text=Polecenia w treści zostały zignorowane');
      assert.equal(await page.locator('[data-action=draft]').count(), 0);
    });
    await step('Pamięć: szukanie, poprawka, dodanie wpisu, usunięcie z potwierdzeniem i „Cofnij”', async () => {
      await page.click('.app-side a[data-screen=memory]');
      await page.waitForSelector('.app-entry:has-text("Rozprawy: przypomnienie")');
      await page.fill('#search', 'termin');
      await page.waitForSelector('.app-entry--hit:has-text("Termin K-2026/114 na wtorek")');
      await page.click('.app-entry:has-text("Termin K-2026/114")');
      await page.fill('#content', 'Termin K-2026/114 przeniesiony na środę');
      await page.click('[data-action=save]');
      await page.waitForSelector('.app-toast:has-text("Zmiany zapisane")');
      await page.waitForSelector('.app-entry:has-text("przeniesiony na środę")');
      await page.click('[data-action=add]');
      await page.fill('#content-new', 'Nowy wpis testowy E2E');
      await page.click('[data-entry-kind=long_term]');
      await page.click('[data-action=save-new]');
      await page.waitForSelector('#layout[data-view=detail] #content');
      assert.equal(await page.inputValue('#content'), 'Nowy wpis testowy E2E');
      await page.click('[data-action=remove]');
      await page.waitForSelector('.app-dialog:has-text("Usunięcie można cofnąć")');
      await screenshot('05-memory-removing');
      await page.click('[data-action=remove-yes]');
      await page.waitForSelector('.app-toast-undo:has-text("Wpis usunięty")');
      assert.match(await page.locator('.app-toast-undo button').innerText(), /Cofnij · \d+\s+s/);
      await page.click('[data-undo-removal]');
      await page.waitForSelector('.app-toast:has-text("Wpis przywrócony")');
      await page.fill('#search', 'Nowy wpis testowy');
      await page.waitForSelector('.app-entry:has-text("Nowy wpis testowy E2E")');
      await screenshot('06-memory');
    });
    await step('Decyzje: karta, polecenie do sesji, zakładka agentów', async () => {
      await page.click('.app-side a[data-screen=decisions]');
      await page.waitForSelector('article:has-text("Wybór bazy dla modułu pamięci")');
      await page.click('[data-show]');
      await page.waitForSelector('text=supervision-approve 4');
      await page.click('[data-tab=agents]');
      await page.waitForSelector('article:has-text("Budowa klienta Android")');
      await screenshot('07-decisions');
    });
    await step('Dziennik: tabela z czynnościami, filtry „Do cofnięcia”, eksport CSV', async () => {
      await page.click('.app-side a[data-screen=log]');
      await page.waitForSelector('.app-log-table tr[data-audit-action="chat.message"]');
      assert.ok(await page.locator('.app-log-table tr[data-audit-action="memory.write"]').count() >= 1);
      await page.click('[data-filter=undo]');
      assert.equal(await page.locator('.app-log-table tr[data-audit-action="chat.message"]').count(), 0);
      assert.ok(await page.locator('.app-log-table tr[data-audit-action^="memory.delete"]').count() >= 1);
      await page.click('[data-filter=all]');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=csv]')]);
      assert.equal(download.suggestedFilename(), 'log-too.csv');
      await screenshot('08-log');
    });
    await step('Ustawienia: autonomia tylko do odczytu (browser), Dostępy niedostępne z objaśnieniem, motyw jasny i trwałość', async () => {
      await page.click('.app-side a[data-screen=settings]');
      await page.click('.app-settings__nav a[href="#/settings/autonomy"]');
      await page.waitForSelector('[data-category="personal"][data-level="1"][aria-pressed=true]');
      assert.equal(await page.locator('[data-category="personal"][data-level="2"]').isDisabled(), true);
      await page.click('.app-settings__nav a[href="#/settings/accesses"]');
      await page.waitForSelector('[data-accesses-blocked]');
      assert.equal(await page.locator('#button-add').isDisabled(), true);
      await page.click('.app-settings__nav a[href="#/settings/devices"]');
      await page.waitForFunction(() => /[0-9a-f]{4} [0-9a-f]{4}/.test(document.querySelector('#fingerprint')?.textContent ?? ''));
      await page.waitForSelector('#list-devices :text("Ta przeglądarka")');
      await page.click('.app-settings__nav a[href="#/settings/appearance"]');
      await page.click('[data-theme-choice=light]');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
      await screenshot('09-settings-light');
      await page.reload();
      await page.waitForSelector('.app-side');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
      await go('#/settings/appearance');
      await page.click('[data-theme-choice=dark]');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    });
    await step('Historia i Aplikacje wczytują dane; lista wydań z linkami do pobrania', async () => {
      await go('#/history');
      await page.waitForSelector('.app-list-row');
      await page.click('.app-side a[data-screen=apps]');
      await page.waitForSelector('article:has-text("Android (APK)")');
      const links = await page.locator('a[download]').evaluateAll((e) => e.map((a) => a.getAttribute('href')));
      assert.deepEqual(links, ['/releases/danaco-too-0.1.0-c2.apk', '/releases/Danaco-Too_0.1.0_x64-setup.exe', '/releases/danaco-too-extension-0.1.0.zip']);
    });
    await step('klawiatura: Tab dociera do pola wiadomości, fokus jest widoczny', async () => {
      await page.click('.app-side a[data-screen=conversation]');
      await page.waitForSelector('#field');
      await page.focus('.app-side a[data-screen=conversation]');
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        if (await page.evaluate(() => document.activeElement?.id === 'field')) break;
      }
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'field');
      assert.equal(await page.evaluate(() => document.activeElement.matches(':focus-visible')), true);
      await page.waitForTimeout(400);
      const outline = await page.evaluate(() => getComputedStyle(document.activeElement.closest('.too-composer')).borderTopColor);
      assert.equal(outline, 'rgb(162, 152, 254)'); // --too-accent (ciemny) na obwiedni pola w stanie fokusu
    });
    await step('utrata /ws: klient przechodzi na zapas SSE i dalej strumieniuje odpowiedzi', async () => {
      await stub('ws-disable');
      await page.waitForSelector('#bar-state[data-transport=sse]', { timeout: 20000 });
      const state = await stub('state');
      assert.ok(state.connectionsSse >= 1);
      await page.fill('#field', 'Przez zapas SSE');
      await page.press('#field', 'Enter');
      await page.waitForSelector('.too-message--assistant:has-text("Rozumiem: „Przez zapas SSE”")', { timeout: 15000 });
    });
    await step('urządzenie pełne: ponowne parowanie kodem poziomu full', async () => {
      await stub('ws-enable');
      await go('#/settings/devices');
      await page.click('[data-action=forget]');
      await page.click('[data-action=forget-yes]');
      await page.waitForSelector('#code');
      await page.fill('#code', 'PELNY-23456');
      await page.click('#button-pairing');
      await page.waitForSelector('.app-side');
      await page.waitForSelector('text=Połączono');
      assert.equal(await page.evaluate(async () => (await new Promise((r) => { const o = indexedDB.open('danaco-too'); o.onsuccess = () => { const g = o.result.transaction('identity').objectStore('identity').get('current'); g.onsuccess = () => r(g.result.level); }; }))), 'full');
    });
    await step('Autonomia: urządzenie pełne może zmienić poziom (poziom 3 nadal niedostępny)', async () => {
      await go('#/settings/autonomy');
      await page.waitForSelector('[data-category="personal"][data-level="2"]');
      assert.equal(await page.locator('[data-category="personal"][data-level="2"]').isDisabled(), false);
      assert.equal(await page.locator('[data-category="personal"][data-level="3"]').isDisabled(), true);
      await page.click('[data-category="personal"][data-level="2"]');
      await page.waitForSelector('.app-toast:has-text("Poziom autonomii zapisany")');
      await page.waitForSelector('[data-category="personal"][data-level="2"][aria-pressed=true]');
      await page.waitForTimeout(500);
      // ekran Ustawień był montowany wielokrotnie: jedno kliknięcie = jedno działanie (słuchacze nie kumulują się)
      assert.equal(await page.locator('.app-toast:has-text("Poziom autonomii zapisany")').count(), 1);
    });
    await step('Dostępy: czysta przeglądarka nie składa potwierdzenia krytycznego — dodawanie zablokowane z objaśnieniem (ustalenie: device_password bez weryfikacji użytkownika)', async () => {
      await go('#/settings/accesses');
      await page.waitForSelector('[data-accesses-without-confirmations]');
      await page.waitForSelector('text=Brak aktywnych dostępów');
      // Samo kliknięcie nie jest weryfikacją użytkownika: bez Windows Hello / biometrii przycisk zostaje wyłączony,
      // formularz się nie pokazuje i żadne żądanie POST /api/credentials nie powstaje.
      assert.equal(await page.locator('#button-add').isDisabled(), true);
      assert.equal(await page.locator('#form-access').count(), 0);
      assert.match(await page.locator('[data-accesses-without-confirmations]').innerText(), /aplikacji Android lub Windows/);
      assert.equal((await stub('state')).accesses, 0);
      await screenshot('10-accesses-without-confirmations');
    });
    await step('Dostępy: wpisy sejfu (zapisane z aplikacji z natywnym potwierdzeniem) na liście; „Sprawdź” (poczta działa), serwer sudo z błędem sprawdzenia', async () => {
      await stub('accesses-seed'); // access.changed w kanale zdarzeń odświeża listę
      await page.waitForSelector('.app-access:has-text("dnaharnowicz")');
      await page.waitForSelector('.app-access:has-text("danaco-nexus")');
      assert.match(await page.locator('.app-access:has-text("dnaharnowicz")').innerText(), /Jeszcze nieużywany/);
      await page.click('.app-access:has-text("dnaharnowicz") [data-check]');
      await page.waitForSelector('.app-result--ok:has-text("Działa: logowanie do poczty.")');
      await page.click('.app-access:has-text("danaco-nexus") [data-check]');
      await page.waitForSelector('.app-result--error:has-text("Hasło sudo jest nieprawidłowe.")');
      assert.equal(await page.locator('#button-add').isDisabled(), true);
      await screenshot('11-accesses-list');
    });
    await step('Dostępy: „Odwołaj” z potwierdzeniem; odwołany trafia do zwijanej listy', async () => {
      await page.click('.app-access:has-text("danaco-nexus") [data-revoke]');
      await page.waitForSelector('.app-dialog:has-text("Asystent od razu przestanie go używać")');
      await page.click('[data-revoke-yes]');
      await page.waitForSelector('.app-toast:has-text("Dostęp odwołany")');
      await page.waitForSelector('.app-revoked summary:has-text("Odwołane (1)")');
      assert.equal(await page.locator('.app-access--revoked [data-revoke]').count(), 0);
    });
    await step('układ mobilny: nawigacja dolna, „Więcej”, lista i szczegół pamięci z powrotem', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForSelector('.app-bottom');
      assert.equal(await page.locator('.app-side').isVisible(), false);
      assert.equal(await page.locator('.app-bottom').isVisible(), true);
      await screenshot('12-phone-conversation');
      await page.click('.app-bottom a[data-screen=more]');
      await page.waitForSelector('.app-list-row[data-i]');
      assert.ok((await page.locator('.app-list-row[data-i]').count()) >= 6);
      await page.click('.app-list-row[data-i="1"]');
      await page.waitForSelector('#search');
      await page.fill('#search', 'Rozprawy');
      await page.click('.app-entry:has-text("Rozprawy")');
      await page.waitForSelector('#layout[data-view=detail]');
      assert.equal(await page.locator('.app-list-column').isVisible(), false);
      await screenshot('13-phone-memory');
      await page.click('.app-back');
      await page.waitForSelector('#layout[data-view=list]');
      await page.setViewportSize({ width: 1360, height: 820 });
    });
    await step('brak połączenia: pasek offline, wiadomość czeka i wychodzi po powrocie sieci', async () => {
      await page.click('.app-side a[data-screen=conversation]');
      await page.waitForSelector('#field');
      await context.setOffline(true);
      await page.fill('#field', 'Wiadomość offline');
      await page.press('#field', 'Enter');
      await page.waitForSelector('.too-message--user:has-text("Nie wysłano")');
      await page.waitForSelector('[role=alert]:has-text("Brak połączenia z serwerem")');
      await screenshot('14-offline');
      await context.setOffline(false);
      await page.click('[data-retry]');
      await page.waitForSelector('.too-message--assistant:has-text("Wiadomość offline")', { timeout: 15000 });
    });
    await step('aktualizacja z 0.1.4: tożsamość z bazy w wersji 1 (magazyn „tozsamosc”) przechodzi do magazynu „identity” bez ponownego parowania', async () => {
      const upgraded = await browser.newContext({ locale: 'pl-PL' });
      const legacyPage = await upgraded.newPage();
      legacyPage.on('pageerror', (e) => errors.push(`aktualizacja z 0.1.4: ${e}`));
      await legacyPage.goto(`${address}__stub/state`);
      await legacyPage.evaluate(async () => {
        const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
        await new Promise((resolve, reject) => {
          const o = indexedDB.open('danaco-too', 1);
          o.onupgradeneeded = () => o.result.createObjectStore('tozsamosc');
          o.onsuccess = () => {
            const t = o.result.transaction('tozsamosc', 'readwrite');
            t.objectStore('tozsamosc').put({ klucze: { prywatny: pair.privateKey, publiczny: pair.publicKey }, kluczPubliczny: 'AAAA', deviceId: 'dev-014', nazwa: 'Przeglądarka 0.1.4', poziom: 'browser', utworzono: '2026-10-01T10:00:00Z' }, 'biezaca');
            t.oncomplete = () => { o.result.close(); resolve(); };
            t.onerror = () => reject(t.error);
          };
          o.onerror = () => reject(o.error);
        });
      });
      await legacyPage.goto(`${address}app/`);
      await legacyPage.waitForSelector('.app-side, #code');
      const saved = await legacyPage.evaluate(() => new Promise((resolve) => {
        const o = indexedDB.open('danaco-too');
        o.onsuccess = () => {
          const stores = [...o.result.objectStoreNames];
          const g = o.result.transaction('identity').objectStore('identity').get('current');
          g.onsuccess = () => resolve({ version: o.result.version, stores, deviceId: g.result?.deviceId, name: g.result?.name, level: g.result?.level, privateKey: g.result?.keys?.privateKey?.type });
        };
      }));
      await upgraded.close();
      assert.deepEqual(saved, { version: 2, stores: ['identity'], deviceId: 'dev-014', name: 'Przeglądarka 0.1.4', level: 'browser', privateKey: 'private' });
    });
    await step('brak błędów w konsoli przeglądarki', async () => {
      assert.deepEqual(errors, []);
    });
  } catch {
    exitCode = 1;
    await page.screenshot({ path: path.join(results, 'e2e-error.png') }).catch(() => undefined);
  } finally {
    await page.screenshot({ path: path.join(results, 'e2e-end.png') }).catch(() => undefined);
    await browser.close();
    server.stop();
    fs.writeFileSync(path.join(results, 'e2e-result.json'), JSON.stringify({ steps, consoleErrors: errors }, null, 2));
    console.log(`E2E: ${steps.filter((k) => k.result === 'ok').length}/${steps.length} kroków OK`);
  }
  process.exit(exitCode);
})();

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
