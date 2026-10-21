// E2E Firefox: rozszerzenie (dist-e2e/firefox) instalowane jako dodatek tymczasowy przez geckodriver (WebDriver W3C,
// /moz/addon/install) w Firefoksie z pakietu Playwright, strony panelu i okienka otwierane pod stałym UUID moz-extension.
// Uruchomienie: node tests/e2e/firefox.mjs  (zrzuty w out/zrzuty/firefox-*.png, kod wyjścia 1 przy błędzie)
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { zipDirectory } from '../../scripts/zip.mjs';
import { ID_GECKO } from '../../scripts/manifest.mjs';
import { katalogAplikacji, katalogZrzutow, KOD, PORT_STRON, sterujAtrapa, uruchomAtrapy, ZAZNACZENIE, zbudujE2E } from './srodowisko.mjs';

// Ścieżka do Firefoksa wyłącznie z FIREFOX_BIN — bez twardego fallbacku do ścieżki jednej maszyny (nieprzenośnej).
const FIREFOX = process.env.FIREFOX_BIN;
if (!FIREFOX) throw new Error('Ustaw FIREFOX_BIN na ścieżkę binarki Firefoksa (np. z pakietu Playwright: npx playwright install firefox).');
const PORT_GD = Number(process.env.TOO_PORT_GECKO ?? 18614);
const UUID = randomUUID();
const BAZA = `moz-extension://${UUID}`;
const GD = `http://127.0.0.1:${PORT_GD}`;
let sesja;

async function wd(metoda, sciezka, cialo) {
  const r = await fetch(`${GD}${sciezka}`, { method: metoda, headers: { 'Content-Type': 'application/json' }, body: cialo === undefined ? undefined : JSON.stringify(cialo) });
  const dane = await r.json();
  if (!r.ok) throw new Error(`${metoda} ${sciezka}: ${dane.value?.error} ${dane.value?.message}`);
  return dane.value;
}
const s = (sciezka) => `/session/${sesja}${sciezka}`;
const js = (skrypt, ...args) => wd('POST', s('/execute/sync'), { script: skrypt, args });
const jsAsync = (skrypt, ...args) => wd('POST', s('/execute/async'), { script: skrypt, args });
/** Nawigacja; strony moz-extension:// WebDriver blokuje w kontekście treści, więc ładuje je kontekst chrome (zasada systemowa). */
async function idz(adres) {
  if (!adres.startsWith('moz-extension:')) return wd('POST', s('/url'), { url: adres });
  await wd('POST', s('/moz/context'), { context: 'chrome' });
  try {
    await js(`const okno = Services.wm.getMostRecentWindow('navigator:browser');
      okno.gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });`, adres);
  } finally {
    await wd('POST', s('/moz/context'), { context: 'content' });
  }
  await czekaj(`załadowanie ${adres}`, async () => (await wd('GET', s('/url'))) === adres && (await js('return document.readyState')) === 'complete');
}

async function czekaj(opis, warunek, ms = 15_000) {
  const koniec = Date.now() + ms;
  let ostatni;
  while (Date.now() < koniec) {
    try { ostatni = await warunek(); if (ostatni) return ostatni; } catch (e) { ostatni = e; }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Nie doczekano: ${opis} (${ostatni})`);
}

async function zrzut(nazwa) {
  await new Promise((r) => setTimeout(r, 450)); // animacje wejścia (280 ms)
  writeFileSync(path.join(katalogZrzutow, `${nazwa}.png`), Buffer.from(await wd('GET', s('/screenshot')), 'base64'));
  console.log(`zrzut: ${nazwa}.png`);
}

async function kliknij(css) {
  const el = await wd('POST', s('/element'), { using: 'css selector', value: css });
  await wd('POST', s(`/element/${Object.values(el)[0]}/click`), {});
}
async function wpisz(css, tekst) {
  const el = await wd('POST', s('/element'), { using: 'css selector', value: css });
  const id = Object.values(el)[0];
  await wd('POST', s(`/element/${id}/clear`), {});
  await wd('POST', s(`/element/${id}/value`), { text: tekst });
}
const tekst = (css) => js('const e = document.querySelector(arguments[0]); return e ? e.textContent : null;', css);

const wyniki = [];
function sprawdz(warunek, opis) {
  wyniki.push({ ok: !!warunek, opis });
  console.log(`${warunek ? 'OK ' : 'BŁĄD'} ${opis}`);
}

async function main() {
  zbudujE2E();
  mkdirSync(path.join(katalogAplikacji, 'out'), { recursive: true });
  const paczka = path.join(katalogAplikacji, 'out', 'e2e-firefox.zip');
  zipDirectory(path.join(katalogAplikacji, 'dist-e2e', 'firefox'), paczka);
  const zatrzymajAtrapy = await uruchomAtrapy();
  const env = { ...process.env };
  delete env.DISPLAY;
  const gd = spawn('geckodriver', ['--host', '127.0.0.1', '--port', String(PORT_GD), '--websocket-port', String(PORT_GD + 1), '--log', 'error', '--allow-system-access'], { env, stdio: 'inherit' });
  try {
    await czekaj('geckodriver', async () => (await (await fetch(`${GD}/status`)).json()).value.ready, 20_000);
    const nowa = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'firefox', 'moz:firefoxOptions': {
      binary: FIREFOX, args: ['-headless'],
      prefs: { 'extensions.webextensions.uuids': JSON.stringify({ [ID_GECKO]: UUID }), 'intl.locale.requested': 'pl', 'intl.accept_languages': 'pl' },
    } } } });
    sesja = nowa.sessionId;
    sprawdz(/^\d+/.test(nowa.capabilities.browserVersion), `Firefox ${nowa.capabilities.browserVersion}`);
    const id = await wd('POST', s('/moz/addon/install'), { addon: readFileSync(paczka).toString('base64'), temporary: true });
    sprawdz(id === ID_GECKO, `dodatek zainstalowany: ${id}`);
    await wd('POST', s('/window/rect'), { width: 380, height: 760 });

    // okienko przed zalogowaniem
    await idz(`${BAZA}/okienko.html`);
    await czekaj('okienko', () => tekst('.komunikat__tytul'));
    sprawdz((await tekst('.komunikat__tytul')) === 'Nie jesteś zalogowany', 'okienko: nie jesteś zalogowany');
    await zrzut('firefox-okienko-niezalogowany');

    // panel: logowanie
    await idz(`${BAZA}/panel.html`);
    await czekaj('formularz logowania', () => js('return !!document.querySelector("#kod")'));
    sprawdz(await js('return typeof browser.sidebarAction.open === "function" && !globalThis.chrome.sidePanel'), 'Firefox: sidebarAction zamiast sidePanel');
    await zrzut('firefox-panel-logowanie');
    await wpisz('#kod', KOD);
    await kliknij('#zaloguj');
    await czekaj('połączenie', async () => (await tekst('#stan')) === 'Połączono', 20_000);
    sprawdz((await js('return document.querySelector("#stan").dataset.transport')) === 'ws', 'kanał zdarzeń: WebSocket /ws');
    const klucz = await jsAsync(`const gotowe = arguments[arguments.length - 1];
      const r = indexedDB.open('danaco-too', 1);
      r.onsuccess = () => { const g = r.result.transaction('tozsamosc').objectStore('tozsamosc').get('biezaca'); g.onsuccess = () => gotowe({ ext: g.result.klucze.prywatny.extractable, alg: g.result.klucze.prywatny.algorithm.name }); };`);
    sprawdz(klucz.ext === false && klucz.alg === 'Ed25519', `klucz Ed25519 niewyeksportowywalny (${JSON.stringify(klucz)})`);
    await zrzut('firefox-panel-pusty');

    // rozmowa
    await wpisz('#pole', 'Cześć z Firefoksa');
    await kliknij('.kompozytor__wyslij');
    await czekaj('odpowiedź', async () => {
      const t = await js('const w = [...document.querySelectorAll(".wiad--as")].at(-1); return w && !w.querySelector(".wiad__meta").textContent.includes("pisze") ? w.textContent : null;');
      return t && t.includes('Cześć z Firefoksa') ? t : null;
    });
    sprawdz(true, 'rozmowa: odpowiedź strumieniowa zakończona');
    await zrzut('firefox-panel-rozmowa');

    // zapytaj o tę stronę: karta z zaznaczeniem, zgoda, wysyłka
    const uchwytPanelu = await wd('GET', s('/window'));
    const karta = await wd('POST', s('/window/new'), { type: 'tab' });
    await wd('POST', s('/window'), { handle: karta.handle });
    await idz(`http://127.0.0.1:${PORT_STRON}/kopie.html`);
    await js('const r = document.createRange(); r.selectNodeContents(document.getElementById("zaznaczenie")); const z = getSelection(); z.removeAllRanges(); z.addRange(r);');
    await wd('POST', s('/window'), { handle: uchwytPanelu });
    await jsAsync(`const gotowe = arguments[arguments.length - 1];
      browser.tabs.query({ url: 'http://127.0.0.1/*' }).then((k) => browser.storage.session.set({ e2eKartaDocelowa: k[0].id })).then(() => gotowe(true));`);
    await kliknij('[data-akcja=strona]');
    await czekaj('karta zgody', () => js('return !!document.querySelector(".zgoda")'));
    const podglad = await tekst('.zgoda');
    sprawdz(podglad.includes('Dokumentacja kopii zapasowych') && podglad.includes(ZAZNACZENIE), 'zgoda: tytuł i zaznaczenie w podglądzie, nic nie wysłane');
    await zrzut('firefox-panel-zgoda');
    await kliknij('[data-akcja=dolacz]');
    await czekaj('załącznik', () => js('return !!document.querySelector(".zalacznik")'));
    await wpisz('#pole', 'Co to znaczy?');
    await kliknij('.kompozytor__wyslij');
    await czekaj('odpowiedź o stronie', async () => {
      const t = await js('const w = [...document.querySelectorAll(".wiad--as")].at(-1); return w && !w.querySelector(".wiad__meta").textContent.includes("pisze") ? w.textContent : null;');
      return t && t.includes('Co to znaczy?') ? t : null;
    });
    const odp = await js('return [...document.querySelectorAll(".wiad--as")].at(-1).textContent');
    sprawdz(odp.includes('DANE-ZEWNETRZNE') && odp.includes(ZAZNACZENIE) && !odp.includes('obcy@example.com'), 'wysłano pytanie + blok danych z zaznaczeniem (bez treści strony)');
    sprawdz((await js('return [...document.querySelectorAll(".wiad--uz .wiad__kontekst")].at(-1).textContent')).includes('Dokumentacja'), 'dymek pytania pokazuje dołączoną stronę');
    await zrzut('firefox-panel-kontekst');

    // okienko „Dziś” po zalogowaniu
    await wd('POST', s('/window/rect'), { width: 360, height: 680 });
    await idz(`${BAZA}/okienko.html`);
    await czekaj('kafle', () => js('return document.querySelectorAll(".kafel").length === 4'));
    sprawdz((await tekst('.termin__tytul')) === 'Rozprawa K-2026/114', 'okienko: termin dnia z /api/kontekst');
    await zrzut('firefox-okienko-dzis');
    const stan = await sterujAtrapa('stan');
    sprawdz(stan.polaczenWs > 0, `atrapa: połączeń WebSocket ${stan.polaczenWs}`);
  } finally {
    if (sesja) await wd('DELETE', `/session/${sesja}`).catch(() => undefined);
    gd.kill('SIGTERM');
    await zatrzymajAtrapy();
  }
  const bledy = wyniki.filter((w) => !w.ok);
  console.log(`\nFirefox E2E: ${wyniki.length - bledy.length}/${wyniki.length} OK`);
  if (bledy.length) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
