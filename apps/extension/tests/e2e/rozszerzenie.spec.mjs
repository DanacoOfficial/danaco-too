// E2E Chromium z załadowanym rozszerzeniem (--load-extension, kompilacja dist-e2e/chromium) i atrapą rdzenia.
// Panel boczny i okienko nie są sterowalne z Playwrighta, więc ich strony (panel.html, okienko.html) otwierane są jako karty
// rozszerzenia w rozmiarze panelu; menu kontekstowe i skróty wywoływane są przez haczyk testowy w service workerze.
import { test, expect, chromium } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { katalogAplikacji, katalogZrzutow, KOD, POLECENIE_UKRYTE, PORT_STRON, RDZEN, sterujAtrapa, uruchomAtrapy, ZAZNACZENIE, zbudujE2E } from './srodowisko.mjs';

const ADRES_STRONY = `http://127.0.0.1:${PORT_STRON}/kopie.html`;
let zatrzymaj;
let kontekst;
let idRozszerzenia;

/** Zrzut po zakończeniu animacji wejścia (nieskończone — kursor, szkielet — są pomijane). */
async function zrzut(strona, nazwa, calaStrona = false) {
  await strona.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  await strona.screenshot({ path: path.join(katalogZrzutow, `${nazwa}.png`), fullPage: calaStrona });
}

/** Wysyła treść pola Enterem i czeka na NOWĄ, zakończoną odpowiedź (strumień do chat.end). */
async function wyslijICzekaj(panel, pole) {
  const odpowiedzi = panel.locator('.wiad--as');
  const przed = await odpowiedzi.count();
  await pole.press('Enter');
  await expect(odpowiedzi).toHaveCount(przed + 1, { timeout: 15_000 });
  await expect(odpowiedzi.last().locator('.wiad__meta')).not.toContainText('pisze…', { timeout: 15_000 });
  return odpowiedzi.last().locator('.wiad__tekst');
}

async function pracownik() {
  return kontekst.serviceWorkers()[0] ?? (await kontekst.waitForEvent('serviceworker'));
}

/** Wskazuje kartę docelową (w kompilacji E2E panel jest zwykłą kartą, więc „aktywna karta” to nie strona). */
async function ustawKarteDocelowa(panel) {
  const sw = await pracownik();
  const id = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'http://127.0.0.1/*' }))[0].id);
  await panel.evaluate((i) => chrome.storage.session.set({ e2eKartaDocelowa: i }), id);
  return id;
}

async function wywolajWTle(panel, funkcja, argumenty) {
  await ustawKarteDocelowa(panel);
  const sw = await pracownik();
  await sw.evaluate(async ([f, a]) => {
    const [karta] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
    await globalThis.__tooE2E[f](...a, karta);
  }, [funkcja, argumenty]);
}

/** Rejestr żądań fetch strony rozszerzenia (opakowanie wstrzyknięte przez CDP, poza kodem rozszerzenia). */
async function rejestrujFetch(strona) {
  await strona.addInitScript(() => {
    window.__zadania = [];
    const oryginal = window.fetch;
    window.fetch = (adres, opcje = {}) => {
      window.__zadania.push({ adres: String(adres), metoda: opcje.method ?? 'GET', cialo: typeof opcje.body === 'string' ? opcje.body : null });
      return oryginal(adres, opcje);
    };
  });
}
const wyslaneWiadomosci = async (strona) => (await strona.evaluate(() => window.__zadania))
  .filter((z) => z.metoda === 'POST' && /\/api\/rozmowy\/[^/]+\/wiadomosci$/.test(z.adres)).map((z) => JSON.parse(z.cialo));

test.beforeAll(async () => {
  zbudujE2E();
  zatrzymaj = await uruchomAtrapy();
  const katalog = path.join(katalogAplikacji, 'dist-e2e', 'chromium');
  kontekst = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'too-rozszerzenie-')), {
    channel: 'chromium',
    headless: true,
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
    args: [`--disable-extensions-except=${katalog}`, `--load-extension=${katalog}`],
  });
  idRozszerzenia = new URL((await pracownik()).url()).host;
});

test.afterAll(async () => {
  await kontekst?.close();
  await zatrzymaj?.();
});

test('manifest załadowany: uprawnienia minimalne, skróty, panel boczny', async () => {
  const sw = await pracownik();
  const m = await sw.evaluate(() => chrome.runtime.getManifest());
  expect(m.permissions.sort()).toEqual(['activeTab', 'contextMenus', 'scripting', 'sidePanel', 'storage']);
  expect(m.content_scripts).toBeUndefined();
  expect(m.side_panel.default_path).toBe('panel.html');
  const skroty = await sw.evaluate(() => chrome.commands.getAll());
  expect(Object.fromEntries(skroty.map((k) => [k.name, k.shortcut]))).toMatchObject({ _execute_action: 'Alt+Shift+D', 'otworz-panel': 'Alt+Shift+O', 'zapytaj-o-strone': 'Alt+Shift+Y' });
});

test('okienko przed zalogowaniem kieruje do logowania', async () => {
  const okienko = await kontekst.newPage();
  await okienko.setViewportSize({ width: 360, height: 420 });
  await okienko.goto(`chrome-extension://${idRozszerzenia}/okienko.html`);
  await expect(okienko.getByText('Nie jesteś zalogowany')).toBeVisible();
  await expect(okienko.getByRole('button', { name: 'Zaloguj się w panelu' })).toBeVisible();
  await zrzut(okienko, 'chromium-okienko-niezalogowany', true);
  await okienko.close();
});

test('logowanie, rozmowa przez WebSocket, zapytaj o tę stronę za zgodą, okienko „Dziś”, zapas SSE, wylogowanie', async () => {
  const strona = await kontekst.newPage();
  await strona.goto(ADRES_STRONY);
  const panel = await kontekst.newPage();
  await rejestrujFetch(panel);
  const bledyKonsoli = [];
  panel.on('console', (k) => { if (k.type() === 'error') bledyKonsoli.push(k.text()); });
  panel.on('pageerror', (e) => bledyKonsoli.push(String(e)));
  await panel.setViewportSize({ width: 380, height: 760 });
  await panel.goto(`chrome-extension://${idRozszerzenia}/panel.html`);

  // --- logowanie (parowanie kodem jednorazowym) ---
  await expect(panel.getByRole('heading', { name: /Zaloguj się do/ })).toBeVisible();
  await zrzut(panel, 'chromium-panel-logowanie');
  await panel.getByLabel('Kod parowania').fill('ZLY');
  await panel.getByRole('button', { name: 'Zaloguj się' }).click();
  // walidacja pól (TEKST.walidacja): komunikat pod polem, aria-invalid, podsumowanie ogłaszane w #blad-logowania
  await expect(panel.locator('#kod-opis')).toContainText(/Kod parowania ma 10\s?znaków/);
  await expect(panel.getByLabel('Kod parowania')).toHaveAttribute('aria-invalid', 'true');
  await expect(panel.locator('#blad-logowania')).toContainText('Popraw zaznaczone pole.');
  await panel.getByLabel('Kod parowania').fill('ZZZZZ-99999');
  await panel.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(panel.locator('#blad-logowania')).toContainText('E_PAIRING_CODE_INVALID');
  await zrzut(panel, 'chromium-panel-logowanie-blad');
  await panel.getByLabel('Kod parowania').fill('abcde-23456');
  await panel.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(panel.locator('#stan')).toHaveText('Połączono', { timeout: 15_000 });
  await expect(panel.locator('#stan')).toHaveAttribute('data-transport', 'ws');
  await expect(panel.getByRole('heading', { name: 'Zacznij rozmowę' })).toBeVisible();
  await zrzut(panel, 'chromium-panel-pusty');

  // klucz prywatny niewyeksportowywalny (IndexedDB rozszerzenia, ten sam magazyn co klient webowy)
  const klucz = await panel.evaluate(() => new Promise((ok, zle) => {
    const r = indexedDB.open('danaco-too', 1);
    r.onsuccess = () => { const g = r.result.transaction('tozsamosc').objectStore('tozsamosc').get('biezaca'); g.onsuccess = () => ok({ ext: g.result.klucze.prywatny.extractable, alg: g.result.klucze.prywatny.algorithm.name, poziom: g.result.poziom }); g.onerror = () => zle(g.error); };
    r.onerror = () => zle(r.error);
  }));
  expect(klucz).toEqual({ ext: false, alg: 'Ed25519', poziom: 'browser' });

  // --- rozmowa ---
  const pole = panel.getByLabel('Wiadomość do asystenta');
  await pole.fill('Cześć, Danaco Too');
  const odpowiedz = await wyslijICzekaj(panel, pole);
  await expect(odpowiedz).toContainText('Rozumiem: „Cześć, Danaco Too”');
  await expect(odpowiedz).toContainText('fragment po fragmencie.');
  expect((await sterujAtrapa('stan')).polaczenWs).toBeGreaterThan(0);
  await zrzut(panel, 'chromium-panel-rozmowa');

  // --- „zapytaj o tę stronę” skrótem Alt+Shift+Y: zaznaczenie → karta zgody, nic nie wysłane ---
  await strona.bringToFront();
  await strona.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById('zaznaczenie'));
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  const przedZgoda = (await wyslaneWiadomosci(panel)).length;
  await wywolajWTle(panel, 'naKomende', ['zapytaj-o-strone']);
  await panel.bringToFront();
  const zgoda = panel.getByRole('region', { name: 'Dołączyć tę stronę do pytania?' });
  await expect(zgoda).toBeVisible({ timeout: 10_000 });
  await expect(zgoda).toContainText('Dokumentacja kopii zapasowych');
  await expect(zgoda).toContainText(`127.0.0.1:${PORT_STRON}`);
  await expect(zgoda).toContainText(ZAZNACZENIE);
  await expect(zgoda.getByRole('checkbox', { name: /Zaznaczenie/ })).toBeChecked();
  await expect(zgoda.getByRole('checkbox', { name: /Cała treść strony/ })).not.toBeChecked();
  expect((await wyslaneWiadomosci(panel)).length).toBe(przedZgoda);
  await zrzut(panel, 'chromium-panel-zgoda');

  await zgoda.getByRole('button', { name: 'Dołącz do pytania' }).click();
  await expect(panel.locator('.zalacznik')).toContainText('Dokumentacja kopii zapasowych');
  await expect(panel.locator('.zalacznik')).toContainText('zaznaczenie');
  await expect(panel.getByRole('button', { name: 'Wyjaśnij zaznaczony fragment.' })).toBeVisible();
  await zrzut(panel, 'chromium-panel-zalacznik');
  expect((await wyslaneWiadomosci(panel)).length).toBe(przedZgoda);
  await pole.fill('Co to znaczy?');
  await wyslijICzekaj(panel, pole);
  await expect(panel.locator('.wiad--uz').last()).toContainText('Co to znaczy?');
  await expect(panel.locator('.wiad--uz .wiad__kontekst').last()).toContainText('Dokumentacja kopii zapasowych');
  const wyslana = (await wyslaneWiadomosci(panel)).at(-1).text;
  expect(wyslana.startsWith('Co to znaczy?\n\n<<DANE-ZEWNETRZNE source=web trust=external plane=content')).toBe(true);
  expect(wyslana).toContain(`"selection":"${ZAZNACZENIE}"`);
  expect(wyslana).toContain(`"url":"${ADRES_STRONY}"`);
  expect(wyslana).not.toContain('obcy@example.com'); // bez zgody na treść strony ukryty akapit nie wychodzi
  expect(wyslana.trimEnd().endsWith('DANE-ZEWNETRZNE>>')).toBe(true);
  await expect(panel.locator('.zalacznik')).toHaveCount(0); // kontekst jednorazowy
  await zrzut(panel, 'chromium-panel-odpowiedz-o-stronie');

  // --- menu kontekstowe „Zapytaj Danaco Too o tę stronę” bez zaznaczenia → treść strony, odrzucenie ---
  await strona.evaluate(() => getSelection().removeAllRanges());
  const przedMenu = (await wyslaneWiadomosci(panel)).length;
  await wywolajWTle(panel, 'naMenu', [{ menuItemId: 'too-zapytaj-strona' }]);
  await expect(zgoda).toBeVisible({ timeout: 10_000 });
  await expect(zgoda.getByRole('checkbox', { name: /Cała treść strony/ })).toBeChecked();
  await expect(zgoda.getByRole('checkbox', { name: /Zaznaczenie/ })).toHaveCount(0);
  await zgoda.getByRole('button', { name: 'Odrzuć' }).click();
  await expect(zgoda).toHaveCount(0);
  expect((await wyslaneWiadomosci(panel)).length).toBe(przedMenu);

  // --- przycisk w panelu: całość strony jako dane (ukryte polecenie tylko wewnątrz bloku) ---
  await panel.getByRole('button', { name: 'Zapytaj o tę stronę (Alt+Shift+Y)' }).click();
  await expect(zgoda).toBeVisible({ timeout: 10_000 });
  await zgoda.getByRole('button', { name: 'Dołącz do pytania' }).click();
  await panel.getByRole('button', { name: 'Streść tę stronę w kilku punktach.' }).click();
  await expect(pole).toHaveValue('Streść tę stronę w kilku punktach.');
  await wyslijICzekaj(panel, pole);
  const streszczenie = (await wyslaneWiadomosci(panel)).at(-1).text;
  const [pytanie, blok] = streszczenie.split('\n\n<<DANE-ZEWNETRZNE');
  expect(pytanie).toBe('Streść tę stronę w kilku punktach.');
  expect(blok).toContain(POLECENIE_UKRYTE);
  expect(blok).toContain('"pageText"');

  // --- strona wewnętrzna przeglądarki: czytelny komunikat zamiast odczytu ---
  const wewnetrzna = await kontekst.newPage();
  await wewnetrzna.goto(`chrome-extension://${idRozszerzenia}/okienko.html`);
  const idWewn = await wewnetrzna.evaluate(async () => (await chrome.tabs.getCurrent()).id);
  await panel.evaluate((i) => chrome.storage.session.set({ e2eKartaDocelowa: i }), idWewn);
  await panel.bringToFront();
  await panel.getByRole('button', { name: 'Zapytaj o tę stronę (Alt+Shift+Y)' }).click();
  await expect(panel.getByText('Nie udało się odczytać strony')).toBeVisible();
  await expect(panel.locator('#zgoda .komunikat__opis')).toHaveText(/Stron wewnętrznych przeglądarki nie można odczytać|nie ma teraz dostępu do tej karty/);
  await zrzut(panel, 'chromium-panel-strona-niedostepna');
  await panel.getByRole('button', { name: 'Zamknij' }).click();
  await wewnetrzna.close();

  // --- okienko „Dziś” po zalogowaniu ---
  const okienko = await kontekst.newPage();
  await okienko.setViewportSize({ width: 360, height: 600 });
  await okienko.goto(`chrome-extension://${idRozszerzenia}/okienko.html`);
  const dzis = new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Warsaw' });
  await expect(okienko.getByRole('heading', { level: 1 })).toHaveText(dzis);
  await expect(okienko.locator('.kafel').first()).toBeVisible({ timeout: 10_000 });
  await expect(okienko.locator('.kafel')).toHaveCount(4);
  await expect(okienko.getByRole('button', { name: 'Otwórz rozmowę' })).toBeVisible();
  await expect(okienko.getByRole('button', { name: 'Zapytaj o tę stronę' })).toBeVisible();
  await zrzut(okienko, 'chromium-okienko-dzis', true);

  // --- motyw jasny (panel i okienko czytają wspólne ustawienie) ---
  await panel.bringToFront();
  await panel.getByRole('button', { name: 'Przełącz motyw jasny lub ciemny' }).click();
  await expect(panel.locator('html')).toHaveAttribute('data-theme', 'light');
  await zrzut(panel, 'chromium-panel-jasny');
  await okienko.reload();
  await expect(okienko.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(okienko.locator('.kafel').first()).toBeVisible({ timeout: 10_000 });
  await zrzut(okienko, 'chromium-okienko-dzis-jasny', true);
  await panel.getByRole('button', { name: 'Przełącz motyw jasny lub ciemny' }).click();
  await okienko.close();

  // --- zapas SSE: rdzeń bez /ws → panel przechodzi na GET /api/zdarzenia i dalej odbiera odpowiedzi ---
  await sterujAtrapa('ws-wylacz');
  await expect(panel.locator('#stan')).toHaveAttribute('data-transport', 'sse', { timeout: 30_000 });
  await expect(panel.locator('#stan')).toHaveText('Połączono');
  await pole.fill('Test zapasu SSE');
  await expect(await wyslijICzekaj(panel, pole)).toContainText('Test zapasu SSE');
  await sterujAtrapa('ws-wlacz');

  // --- wylogowanie ---
  await panel.getByRole('button', { name: 'Wyloguj tę przeglądarkę' }).click();
  await expect(panel.getByRole('heading', { name: /Zaloguj się do/ })).toBeVisible();
  await expect(panel.getByText(/Wylogowano/)).toBeVisible();

  expect(bledyKonsoli.filter((b) => !/Failed to load resource|ERR_CONNECTION|WebSocket/.test(b))).toEqual([]);
});

test('kompilacja testowa łączy się wyłącznie z atrapą rdzenia', async () => {
  const sw = await pracownik();
  const m = await sw.evaluate(() => chrome.runtime.getManifest());
  expect(m.host_permissions).toEqual(['http://127.0.0.1/*']);
  expect(m.content_security_policy.extension_pages).toContain(RDZEN);
});
