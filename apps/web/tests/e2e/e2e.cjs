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
  const stub = async (action) => (await fetch(`${address}__atrapa/${action}`)).json();
  const screenshot = (name) => page.screenshot({ path: path.join(results, `zrzut-${name}.png`) }).catch(() => undefined);
  const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); };
  let exitCode = 0;
  try {
    await step('ekran parowania opisuje, skąd wziąć kod; polecenie serwera tylko w „Szczegóły”', async () => {
      await page.goto(`${address}app/`);
      await page.waitForSelector('#kod');
      const text = await page.locator('.too-parowanie').innerText();
      assert.match(text, /Jak uzyskać kod/);
      assert.equal(await page.getAttribute('[data-tryb="pierwsze"]', 'aria-pressed'), 'true', 'nowe urządzenie: domyślnie „Pierwsze urządzenie”');
      assert.match(text, /Kod rejestracji/);
      await page.click('[data-tryb="kolejne"]');
      assert.match(await page.locator('.too-parowanie').innerText(), /Ustawienia\s→\sUrządzenia/);
      assert.equal(await page.getAttribute('[data-tryb="kolejne"]', 'aria-pressed'), 'true');
      assert.doesNotMatch(text, /danaco_too|Ed25519|\brdze[nń]/);
      assert.match(await page.locator('.too-parowanie').textContent(), /danaco_too\.admin pair/);
      await screenshot('00-parowanie');
    });
    await step('system projektowy Too: tokeny --too-*, brak odwołań do cudzej rodziny, ciemny motyw domyślny', async () => {
      const data = await page.evaluate(() => {
        const s = getComputedStyle(document.documentElement);
        const all = [...document.styleSheets].flatMap((a) => { try { return [...a.cssRules].map((r) => r.cssText); } catch { return []; } }).join('\n');
        return { background: s.getPropertyValue('--too-tlo').trim(), accent: s.getPropertyValue('--too-akcent').trim(), theme: document.documentElement.dataset.theme, nexus: /nexus/i.test(all + document.documentElement.outerHTML) };
      });
      assert.equal(data.theme, 'dark');
      assert.equal(data.background.toUpperCase(), '#0D0F17');
      assert.equal(data.accent.toUpperCase(), '#A298FE');
      assert.equal(data.nexus, false);
    });
    await step('walidacja: krótki kod i pusta nazwa — komunikaty pod polami, aria-invalid, ognisko na pierwszym polu', async () => {
      await page.fill('#kod', 'ABC');
      await page.fill('#nazwa', '');
      await page.click('#przycisk-parowania');
      await page.waitForSelector('#kod[aria-invalid=true]');
      assert.equal(await page.locator('#nazwa').getAttribute('aria-invalid'), 'true');
      assert.match(await page.locator('#kod-opis').innerText(), /Kod parowania ma 10\s?znaków/);
      assert.match(await page.locator('#nazwa-opis').innerText(), /Uzupełnij to pole\./);
      assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'kod');
      assert.equal(await page.locator('.app-boczny').count(), 0, 'bez żądania parowania');
      await page.fill('#kod', 'ABCDE-23456');
      await page.fill('#nazwa', 'Chrome · Linux');
      await page.locator('#nazwa').blur();
      assert.equal(await page.locator('#kod').getAttribute('aria-invalid'), null, 'błąd znika po poprawieniu');
      assert.match(await page.locator('#kod-opis').innerText(), /jednorazowy/, 'wraca opis pierwotny');
    });
    await step('ruch: przejście ekranu animowane, przy ograniczonym ruchu bez animacji', async () => {
      const count = () => page.evaluate(() => document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).length);
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition))
        .map((a) => a.finished.catch(() => null)))); // poprzedni krok: sygnały błędów pól jeszcze trwają
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.fill('#kod', 'ABC');
      await page.click('#przycisk-parowania');
      assert.equal(await count(), 0, 'reduced-motion: żadnej animacji WAAPI');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.fill('#kod', 'AB');
      await page.click('#przycisk-parowania');
      assert.ok(await count() >= 1, 'sygnał błędu pola animowany');
      await page.fill('#kod', '');
    });
    await step('zły kod pokazuje błąd i nie loguje', async () => {
      await page.fill('#kod', 'ZLYKOD0000');
      await page.click('#przycisk-parowania');
      await page.waitForSelector('#blad-parowania .too-komunikat--blad');
      assert.match(await page.locator('#blad-parowania').innerText(), /Kod jest błędny lub wygasł\.[\s\S]*Poproś o\s?nowy kod/);
      assert.equal(await page.locator('.app-boczny').count(), 0);
    });
    await step('poprawny kod paruje urządzenie (klucz Ed25519, podpis rejestracji), poziom browser', async () => {
      await page.fill('#kod', 'ABCDE-23456');
      await page.click('#przycisk-parowania');
      await page.waitForSelector('.app-boczny');
      await page.waitForSelector('text=Połączono');
    });
    await step('kanał główny to WebSocket (wyzwanie podpisane kluczem urządzenia), SSE nieużyte', async () => {
      await page.waitForSelector('#belka-stan[data-transport=ws]');
      const state = await stub('stan');
      assert.ok(state.wsConnections >= 1, `połączeń WebSocket: ${state.wsConnections}`);
      assert.equal(state.connectionsSse, 0);
    });
    await step('panel „Teraz” pokazuje wersję z mock-core', async () => {
      await page.waitForSelector('#panel-teraz :text("0.2.0")');
      await screenshot('01-rozmowa-pusta');
    });
    await step('odpowiedź przychodzi strumieniowo przez WebSocket (fragmenty rosną)', async () => {
      await page.fill('#pole', 'Dzień dobry');
      await page.press('#pole', 'Enter');
      const reply = page.locator('.too-wiad--as .app-tekst-odpowiedzi').last();
      await reply.waitFor();
      const length = new Set();
      for (let i = 0; i < 200; i++) {
        length.add((await reply.innerText()).length);
        if ((await reply.innerText()).includes('przesyłana strumieniem fragment po fragmencie.')) break;
        await page.waitForTimeout(15);
      }
      assert.ok(length.size >= 3, `oczekiwano kilku etapów odpowiedzi, było ${length.size}`);
      assert.match(await reply.innerText(), /Rozumiem: „Dzień dobry”/);
      await screenshot('02-rozmowa');
    });
    await step('po odświeżeniu tożsamość i historia rozmowy zostają, lista „Ostatnie rozmowy” w pasku bocznym', async () => {
      await page.reload();
      await page.waitForSelector('.app-boczny');
      await page.waitForSelector('.too-wiad--uz:has-text("Dzień dobry")');
      await page.waitForSelector('#ostatnie-rozmowy .app-rozmowa-poz');
      assert.equal(await page.locator('#kod').count(), 0);
    });
    await step('Kontekst: zdanie podsumowania, kafle, terminy i agenci z API rdzenia', async () => {
      await page.click('.app-boczny a[data-ekran=kontekst]');
      await page.waitForSelector('.app-zdanie');
      assert.match(await page.locator('.app-zdanie').innerText(), /Serwer działa \(wersja 0\.2\.0\)\..*Decyzje do podjęcia: 1\./s);
      assert.match(await page.locator('.too-kafel:has-text("Nieprzeczytana poczta")').innerText(), /1/);
      assert.match(await page.locator('.too-kafel:has-text("Koszt asystenta")').innerText(), /1,24 USD/);
      await page.waitForSelector('.app-termin:has-text("Rozprawa K-2026/114")');
      await page.waitForSelector('text=Na żywo');
      await screenshot('03-kontekst');
    });
    await step('Wiadomości: lista z poziomem autonomii, wiadomość z poleceniem jako dane, filtr, szkic i zatwierdzenie', async () => {
      await page.click('.app-boczny a[data-ekran=wiadomosci]');
      await page.waitForSelector('.app-wiad');
      assert.equal(await page.locator('.app-wiad').count(), 3);
      assert.equal(await page.locator('.app-wiad--dane').count(), 1);
      assert.match(await page.locator('.app-wiad--dane').innerText(), /Polecenia zablokowane/);
      assert.match(await page.locator('.app-wiad[data-wiad="11"]').innerText(), /Poziom 1 · szkic/);
      await page.click('[data-etykieta=important]');
      await page.waitForFunction(() => document.querySelectorAll('.app-wiad').length === 1);
      await page.click('[data-etykieta=""]');
      await page.waitForFunction(() => document.querySelectorAll('.app-wiad').length === 3);
      await page.click('.app-wiad[data-wiad="11"]');
      await page.click('[data-akcja=szkic]');
      await page.waitForSelector('#projekt:has-text("potwierdzam czwartek")');
      await screenshot('04-wiadomosci-szkic');
      await page.click('[data-akcja=wyslij]');
      await page.waitForSelector('.app-toast:has-text("zatwierdzona")');
      await page.waitForSelector('.app-kolejka:has-text("W kolejce")');
      await page.click('.app-wiad[data-wiad="13"]');
      await page.waitForSelector('text=Polecenia w treści zostały zignorowane');
      assert.equal(await page.locator('[data-akcja=szkic]').count(), 0);
    });
    await step('Pamięć: szukanie, poprawka, dodanie wpisu, usunięcie z potwierdzeniem i „Cofnij”', async () => {
      await page.click('.app-boczny a[data-ekran=pamiec]');
      await page.waitForSelector('.app-wpis:has-text("Rozprawy: przypomnienie")');
      await page.fill('#szukaj', 'termin');
      await page.waitForSelector('.app-wpis--trafienie:has-text("Termin K-2026/114 na wtorek")');
      await page.click('.app-wpis:has-text("Termin K-2026/114")');
      await page.fill('#tresc', 'Termin K-2026/114 przeniesiony na środę');
      await page.click('[data-akcja=zapisz]');
      await page.waitForSelector('.app-toast:has-text("Zmiany zapisane")');
      await page.waitForSelector('.app-wpis:has-text("przeniesiony na środę")');
      await page.click('[data-akcja=dodaj]');
      await page.fill('#tresc-nowy', 'Nowy wpis testowy E2E');
      await page.click('[data-rodzaj-wpisu=long_term]');
      await page.click('[data-akcja=zapisz-nowy]');
      await page.waitForSelector('#uklad[data-widok=szczegol] #tresc');
      assert.equal(await page.inputValue('#tresc'), 'Nowy wpis testowy E2E');
      await page.click('[data-akcja=usun]');
      await page.waitForSelector('.app-dialog:has-text("Usunięcie można cofnąć")');
      await screenshot('05-pamiec-usuwanie');
      await page.click('[data-akcja=usun-tak]');
      await page.waitForSelector('.app-toast-cofnij:has-text("Wpis usunięty")');
      assert.match(await page.locator('.app-toast-cofnij button').innerText(), /Cofnij · \d+\s+s/);
      await page.click('[data-cofnij-usuniecie]');
      await page.waitForSelector('.app-toast:has-text("Wpis przywrócony")');
      await page.fill('#szukaj', 'Nowy wpis testowy');
      await page.waitForSelector('.app-wpis:has-text("Nowy wpis testowy E2E")');
      await screenshot('06-pamiec');
    });
    await step('Decyzje: karta, polecenie do sesji, zakładka agentów', async () => {
      await page.click('.app-boczny a[data-ekran=decyzje]');
      await page.waitForSelector('article:has-text("Wybór bazy dla modułu pamięci")');
      await page.click('[data-pokaz]');
      await page.waitForSelector('text=nadzor-akceptuj 4');
      await page.click('[data-tab=agenci]');
      await page.waitForSelector('article:has-text("Budowa klienta Android")');
      await screenshot('07-decyzje');
    });
    await step('Dziennik: tabela z czynnościami, filtry „Do cofnięcia”, eksport CSV', async () => {
      await page.click('.app-boczny a[data-ekran=dziennik]');
      await page.waitForSelector('.app-dz-tabela tr[data-czynnosc="chat.message"]');
      assert.ok(await page.locator('.app-dz-tabela tr[data-czynnosc="memory.write"]').count() >= 1);
      await page.click('[data-filtr=cofniecie]');
      assert.equal(await page.locator('.app-dz-tabela tr[data-czynnosc="chat.message"]').count(), 0);
      assert.ok(await page.locator('.app-dz-tabela tr[data-czynnosc^="memory.delete"]').count() >= 1);
      await page.click('[data-filtr=wszystko]');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-akcja=csv]')]);
      assert.equal(download.suggestedFilename(), 'dziennik-too.csv');
      await screenshot('08-dziennik');
    });
    await step('Ustawienia: autonomia tylko do odczytu (browser), Dostępy niedostępne z objaśnieniem, motyw jasny i trwałość', async () => {
      await page.click('.app-boczny a[data-ekran=ustawienia]');
      await page.click('.app-ustawienia__nav a[href="#/ustawienia/autonomia"]');
      await page.waitForSelector('[data-kategoria="osobiste"][data-poziom="1"][aria-pressed=true]');
      assert.equal(await page.locator('[data-kategoria="osobiste"][data-poziom="2"]').isDisabled(), true);
      await page.click('.app-ustawienia__nav a[href="#/ustawienia/dostepy"]');
      await page.waitForSelector('[data-dostepy-zablokowane]');
      assert.equal(await page.locator('#przycisk-dodaj').isDisabled(), true);
      await page.click('.app-ustawienia__nav a[href="#/ustawienia/urzadzenia"]');
      await page.waitForFunction(() => /[0-9a-f]{4} [0-9a-f]{4}/.test(document.querySelector('#odcisk')?.textContent ?? ''));
      await page.waitForSelector('#lista-urzadzen :text("Ta przeglądarka")');
      await page.click('.app-ustawienia__nav a[href="#/ustawienia/wyglad"]');
      await page.click('[data-motyw=light]');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
      await screenshot('09-ustawienia-jasny');
      await page.reload();
      await page.waitForSelector('.app-boczny');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
      await go('#/ustawienia/wyglad');
      await page.click('[data-motyw=dark]');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    });
    await step('Historia i Aplikacje wczytują dane; lista wydań z linkami do pobrania', async () => {
      await go('#/historia');
      await page.waitForSelector('.app-wiersz');
      await page.click('.app-boczny a[data-ekran=aplikacje]');
      await page.waitForSelector('article:has-text("Android (APK)")');
      const links = await page.locator('a[download]').evaluateAll((e) => e.map((a) => a.getAttribute('href')));
      assert.deepEqual(links, ['/releases/danaco-too-0.1.0-c2.apk', '/releases/Danaco-Too_0.1.0_x64-setup.exe', '/releases/danaco-too-extension-0.1.0.zip']);
    });
    await step('klawiatura: Tab dociera do pola wiadomości, fokus jest widoczny', async () => {
      await page.click('.app-boczny a[data-ekran=rozmowa]');
      await page.waitForSelector('#pole');
      await page.focus('.app-boczny a[data-ekran=rozmowa]');
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        if (await page.evaluate(() => document.activeElement?.id === 'pole')) break;
      }
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'pole');
      assert.equal(await page.evaluate(() => document.activeElement.matches(':focus-visible')), true);
      await page.waitForTimeout(400);
      const outline = await page.evaluate(() => getComputedStyle(document.activeElement.closest('.too-kompozytor')).borderTopColor);
      assert.equal(outline, 'rgb(162, 152, 254)'); // --too-akcent (ciemny) na obwiedni pola w stanie fokusu
    });
    await step('utrata /ws: klient przechodzi na zapas SSE i dalej strumieniuje odpowiedzi', async () => {
      await stub('ws-wylacz');
      await page.waitForSelector('#belka-stan[data-transport=sse]', { timeout: 20000 });
      const state = await stub('stan');
      assert.ok(state.connectionsSse >= 1);
      await page.fill('#pole', 'Przez zapas SSE');
      await page.press('#pole', 'Enter');
      await page.waitForSelector('.too-wiad--as:has-text("Rozumiem: „Przez zapas SSE”")', { timeout: 15000 });
    });
    await step('urządzenie pełne: ponowne parowanie kodem poziomu full', async () => {
      await stub('ws-wlacz');
      await go('#/ustawienia/urzadzenia');
      await page.click('[data-akcja=zapomnij]');
      await page.click('[data-akcja=zapomnij-tak]');
      await page.waitForSelector('#kod');
      await page.fill('#kod', 'PELNY-23456');
      await page.click('#przycisk-parowania');
      await page.waitForSelector('.app-boczny');
      await page.waitForSelector('text=Połączono');
      assert.equal(await page.evaluate(async () => (await new Promise((r) => { const o = indexedDB.open('danaco-too'); o.onsuccess = () => { const g = o.result.transaction('tozsamosc').objectStore('tozsamosc').get('biezaca'); g.onsuccess = () => r(g.result.level); }; }))), 'full');
    });
    await step('Autonomia: urządzenie pełne może zmienić poziom (poziom 3 nadal niedostępny)', async () => {
      await go('#/ustawienia/autonomia');
      await page.waitForSelector('[data-kategoria="osobiste"][data-poziom="2"]');
      assert.equal(await page.locator('[data-kategoria="osobiste"][data-poziom="2"]').isDisabled(), false);
      assert.equal(await page.locator('[data-kategoria="osobiste"][data-poziom="3"]').isDisabled(), true);
      await page.click('[data-kategoria="osobiste"][data-poziom="2"]');
      await page.waitForSelector('.app-toast:has-text("Poziom autonomii zapisany")');
      await page.waitForSelector('[data-kategoria="osobiste"][data-poziom="2"][aria-pressed=true]');
      await page.waitForTimeout(500);
      // ekran Ustawień był montowany wielokrotnie: jedno kliknięcie = jedno działanie (słuchacze nie kumulują się)
      assert.equal(await page.locator('.app-toast:has-text("Poziom autonomii zapisany")').count(), 1);
    });
    await step('Dostępy: czysta przeglądarka nie składa potwierdzenia krytycznego — dodawanie zablokowane z objaśnieniem (ustalenie: device_password bez weryfikacji użytkownika)', async () => {
      await go('#/ustawienia/dostepy');
      await page.waitForSelector('[data-dostepy-bez-potwierdzenia]');
      await page.waitForSelector('text=Brak aktywnych dostępów');
      // Samo kliknięcie nie jest weryfikacją użytkownika: bez Windows Hello / biometrii przycisk zostaje wyłączony,
      // formularz się nie pokazuje i żadne żądanie POST /api/credentials nie powstaje.
      assert.equal(await page.locator('#przycisk-dodaj').isDisabled(), true);
      assert.equal(await page.locator('#formularz-dostepu').count(), 0);
      assert.match(await page.locator('[data-dostepy-bez-potwierdzenia]').innerText(), /aplikacji Android lub Windows/);
      assert.equal((await stub('stan')).accesses, 0);
      await screenshot('10-dostepy-bez-potwierdzenia');
    });
    await step('Dostępy: wpisy sejfu (zapisane z aplikacji z natywnym potwierdzeniem) na liście; „Sprawdź” (poczta działa), serwer sudo z błędem sprawdzenia', async () => {
      await stub('dostepy-zasiej'); // access.changed w kanale zdarzeń odświeża listę
      await page.waitForSelector('.app-dostep:has-text("dnaharnowicz")');
      await page.waitForSelector('.app-dostep:has-text("danaco-nexus")');
      assert.match(await page.locator('.app-dostep:has-text("dnaharnowicz")').innerText(), /Jeszcze nieużywany/);
      await page.click('.app-dostep:has-text("dnaharnowicz") [data-sprawdz]');
      await page.waitForSelector('.app-wynik--ok:has-text("Działa: logowanie do poczty.")');
      await page.click('.app-dostep:has-text("danaco-nexus") [data-sprawdz]');
      await page.waitForSelector('.app-wynik--blad:has-text("Hasło sudo jest nieprawidłowe.")');
      assert.equal(await page.locator('#przycisk-dodaj').isDisabled(), true);
      await screenshot('11-dostepy-lista');
    });
    await step('Dostępy: „Odwołaj” z potwierdzeniem; odwołany trafia do zwijanej listy', async () => {
      await page.click('.app-dostep:has-text("danaco-nexus") [data-odwolaj]');
      await page.waitForSelector('.app-dialog:has-text("Asystent od razu przestanie go używać")');
      await page.click('[data-odwolaj-tak]');
      await page.waitForSelector('.app-toast:has-text("Dostęp odwołany")');
      await page.waitForSelector('.app-odwolane summary:has-text("Odwołane (1)")');
      assert.equal(await page.locator('.app-dostep--odwolany [data-odwolaj]').count(), 0);
    });
    await step('układ mobilny: nawigacja dolna, „Więcej”, lista i szczegół pamięci z powrotem', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForSelector('.app-dol');
      assert.equal(await page.locator('.app-boczny').isVisible(), false);
      assert.equal(await page.locator('.app-dol').isVisible(), true);
      await screenshot('12-telefon-rozmowa');
      await page.click('.app-dol a[data-ekran=wiecej]');
      await page.waitForSelector('.app-wiersz[data-i]');
      assert.ok((await page.locator('.app-wiersz[data-i]').count()) >= 6);
      await page.click('.app-wiersz[data-i="1"]');
      await page.waitForSelector('#szukaj');
      await page.fill('#szukaj', 'Rozprawy');
      await page.click('.app-wpis:has-text("Rozprawy")');
      await page.waitForSelector('#uklad[data-widok=szczegol]');
      assert.equal(await page.locator('.app-kolumna-listy').isVisible(), false);
      await screenshot('13-telefon-pamiec');
      await page.click('.app-wstecz');
      await page.waitForSelector('#uklad[data-widok=lista]');
      await page.setViewportSize({ width: 1360, height: 820 });
    });
    await step('brak połączenia: pasek offline, wiadomość czeka i wychodzi po powrocie sieci', async () => {
      await page.click('.app-boczny a[data-ekran=rozmowa]');
      await page.waitForSelector('#pole');
      await context.setOffline(true);
      await page.fill('#pole', 'Wiadomość offline');
      await page.press('#pole', 'Enter');
      await page.waitForSelector('.too-wiad--uz:has-text("Nie wysłano")');
      await page.waitForSelector('[role=alert]:has-text("Brak połączenia z serwerem")');
      await screenshot('14-offline');
      await context.setOffline(false);
      await page.click('[data-ponow]');
      await page.waitForSelector('.too-wiad--as:has-text("Wiadomość offline")', { timeout: 15000 });
    });
    await step('brak błędów w konsoli przeglądarki', async () => {
      assert.deepEqual(errors, []);
    });
  } catch {
    exitCode = 1;
    await page.screenshot({ path: path.join(results, 'e2e-blad.png') }).catch(() => undefined);
  } finally {
    await page.screenshot({ path: path.join(results, 'e2e-koniec.png') }).catch(() => undefined);
    await browser.close();
    server.stop();
    fs.writeFileSync(path.join(results, 'e2e-wynik.json'), JSON.stringify({ steps, consoleErrors: errors }, null, 2));
    console.log(`E2E: ${steps.filter((k) => k.result === 'ok').length}/${steps.length} kroków OK`);
  }
  process.exit(exitCode);
})();
