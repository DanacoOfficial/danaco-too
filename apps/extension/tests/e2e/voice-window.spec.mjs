// E2E Chromium: rozmowa głosowa w panelu (atrapa mikrofonu --use-fake-device-for-media-stream z plikiem WAV: ton, potem
// cisza — koniec wypowiedzi wykrywa VAD), rozpoznanie i synteza przez trasy rdzenia (voice.stt, voice.tts), skrót
// Alt+Shift+M, odmowa i karta zgody na mikrofon, odłączenie panelu do okna (chrome.windows.create, zapamiętane położenie).
// Trasy /api/voice/* przechwytuje Playwright: żądanie rozpoznania jest najpierw przekazywane do atrapy rdzenia, która
// sprawdza podpis Ed25519 nad bajtami nagrania (401 = podpis odrzucony; inaczej przyjęty), potem test zwraca transkrypcję.
import { test, expect, chromium } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { katalogAplikacji, katalogZrzutow, KOD, uruchomAtrapy, zbudujE2E } from './environment.mjs';

const PYTANIE = 'Jaka jest pogoda w Warszawie?';
let zatrzymaj;
let kontekst;
let idRozszerzenia;
const zadaniaRozpoznania = [];
const zadaniaSyntezy = [];

/** WAV PCM 16-bit mono 48 kHz: [sekundy, amplituda, częstotliwość] kolejnych odcinków. */
function wav(odcinki, czestotliwosc = 48_000) {
  const probki = odcinki.flatMap(([s, a, f]) => Array.from({ length: Math.round(s * czestotliwosc) }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / czestotliwosc)));
  const dane = Buffer.alloc(probki.length * 2);
  probki.forEach((p, i) => dane.writeInt16LE(Math.round(p * 32767), i * 2));
  const n = Buffer.alloc(44);
  n.write('RIFF', 0); n.writeUInt32LE(36 + dane.length, 4); n.write('WAVE', 8); n.write('fmt ', 12);
  n.writeUInt32LE(16, 16); n.writeUInt16LE(1, 20); n.writeUInt16LE(1, 22); n.writeUInt32LE(czestotliwosc, 24);
  n.writeUInt32LE(czestotliwosc * 2, 28); n.writeUInt16LE(2, 32); n.writeUInt16LE(16, 34); n.write('data', 36); n.writeUInt32LE(dane.length, 40);
  return Buffer.concat([n, dane]);
}

async function zrzut(strona, nazwa) {
  await strona.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  await strona.screenshot({ path: path.join(katalogZrzutow, `${nazwa}.png`) });
}

async function pracownik() {
  return kontekst.serviceWorkers()[0] ?? (await kontekst.waitForEvent('serviceworker'));
}

/** Trasy głosu: rozpoznanie (po sprawdzeniu podpisu przez atrapę) i synteza (krótki dźwięk WAV). */
async function podepnijGlos(strona) {
  await strona.route('**/api/voice/recognize**', async (trasa) => {
    const z = trasa.request();
    const odAtrapy = await trasa.fetch(); // atrapa weryfikuje podpis nad ciałem binarnym: 401 = zły podpis
    zadaniaRozpoznania.push({ adres: z.url(), naglowki: z.headers(), bajty: z.postDataBuffer()?.length ?? 0, statusAtrapy: odAtrapy.status() });
    await trasa.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: PYTANIE, language: 'pl-PL', segments: 1, confidence: 0.93 }) });
  });
  await strona.route('**/api/voice/synthesize', async (trasa) => {
    zadaniaSyntezy.push(trasa.request().postDataJSON());
    const dzwiek = wav([[1.6, 0.2, 330]], 24_000);
    await trasa.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ audio: dzwiek.toString('base64'), mimeType: 'audio/wav', bytes: dzwiek.length }) });
  });
}

/** Logowanie kodem atrapy, gdy profil jest świeży (po błędzie testu Playwright startuje nowy proces i nowy profil). */
async function zalogujJesliTrzeba(panel) {
  const kod = panel.getByLabel('Kod parowania');
  await expect(kod.or(panel.locator('#mikrofon'))).toBeVisible({ timeout: 10_000 });
  if (await kod.isVisible()) {
    await kod.fill(KOD);
    await panel.getByRole('button', { name: 'Zaloguj się' }).click();
  }
  await expect(panel.locator('#stan')).toHaveText('Połączono', { timeout: 15_000 });
}

async function otworzPanel(rozmiar = { width: 380, height: 760 }) {
  const panel = await kontekst.newPage();
  await podepnijGlos(panel);
  await panel.setViewportSize(rozmiar);
  await panel.goto(`chrome-extension://${idRozszerzenia}/panel.html`);
  await zalogujJesliTrzeba(panel);
  return panel;
}

test.beforeAll(async () => {
  zbudujE2E();
  zatrzymaj = await uruchomAtrapy();
  const katalog = path.join(katalogAplikacji, 'dist-e2e', 'chromium');
  const tmp = mkdtempSync(path.join(tmpdir(), 'too-glos-'));
  const plikWav = path.join(tmp, 'wypowiedz.wav');
  writeFileSync(plikWav, wav([[0.4, 0, 0], [1.4, 0.35, 220], [4, 0, 0]])); // plik w pętli: ton 1,4 s co 5,8 s
  kontekst = await chromium.launchPersistentContext(path.join(tmp, 'profil'), {
    channel: 'chromium',
    headless: true,
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
    args: [
      `--disable-extensions-except=${katalog}`, `--load-extension=${katalog}`,
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${plikWav}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  idRozszerzenia = new URL((await pracownik()).url()).host;
});

test.afterAll(async () => {
  await kontekst?.close();
  await zatrzymaj?.();
});

test('manifest: skrót rozmowy głosowej Alt+Shift+M, odczyt dźwięku z blob:', async () => {
  const sw = await pracownik();
  const skroty = await sw.evaluate(() => chrome.commands.getAll());
  expect(Object.fromEntries(skroty.map((k) => [k.name, k.shortcut]))).toMatchObject({ 'rozmowa-glosowa': 'Alt+Shift+M' });
  const m = await sw.evaluate(() => chrome.runtime.getManifest());
  expect(m.content_security_policy.extension_pages).toContain('media-src blob:;');
});

test('głos: mikrofon w panelu, VAD, rozpoznanie przez rdzeń, wiadomość, odczyt odpowiedzi, skrót klawiaturowy', async () => {
  const panel = await otworzPanel();
  const bledy = [];
  panel.on('pageerror', (e) => bledy.push(String(e)));
  await expect(panel.getByText('rozmowa głosowa')).toBeVisible();

  const mikrofon = panel.locator('#mikrofon');
  await expect(mikrofon).toHaveAttribute('aria-label', 'Rozmowa głosowa');
  await expect(mikrofon).toHaveAttribute('title', 'Rozmowa głosowa (Alt+Shift+M)');
  await zrzut(panel, 'chromium-glos-gotowy');
  await mikrofon.click();
  await expect(panel.locator('#stan-glosu')).toHaveText('Słucham…');
  await expect(mikrofon).toHaveAttribute('aria-label', 'Zakończ wypowiedź');
  await expect(mikrofon).toHaveAttribute('aria-pressed', 'true');
  await zrzut(panel, 'chromium-glos-slucham');

  // koniec wypowiedzi sam (cisza po tonie) → rozpoznanie → wiadomość użytkownika → odpowiedź → odczyt
  await expect(panel.locator('.wiad--uz').last()).toContainText(PYTANIE, { timeout: 20_000 });
  const odpowiedz = panel.locator('.wiad--as').last();
  await expect(odpowiedz.locator('.wiad__tekst')).toContainText(`Rozumiem: „${PYTANIE}”`, { timeout: 15_000 });
  await expect(panel.locator('#stan-glosu')).toHaveText('Odczytuję odpowiedź…', { timeout: 10_000 });
  await expect(mikrofon).toHaveAttribute('aria-label', 'Przerwij odczyt');
  await zrzut(panel, 'chromium-glos-odczyt');
  await expect(panel.locator('#stan-glosu')).toBeEmpty({ timeout: 15_000 });
  await expect(mikrofon).toHaveAttribute('aria-label', 'Rozmowa głosowa');
  await zrzut(panel, 'chromium-glos-po-rozmowie');

  expect(zadaniaRozpoznania).toHaveLength(1);
  const [stt] = zadaniaRozpoznania;
  expect(stt.adres).toMatch(/\/api\/voice\/recognize\?codec=WEBM_OPUS&frequency=48000$/);
  expect(stt.naglowki['content-type']).toBe('audio/webm');
  expect(stt.naglowki['x-too-signature']).toBeTruthy();
  expect(stt.bajty).toBeGreaterThan(2_000);
  expect([401, 403]).not.toContain(stt.statusAtrapy); // podpis nad bajtami nagrania przyjęty (dalej atrapa trasy nie zna)
  expect(zadaniaSyntezy).toHaveLength(1);
  expect(zadaniaSyntezy[0].text).toContain(`Rozumiem: „${PYTANIE}”`);
  expect(zadaniaSyntezy[0].text).not.toMatch(/[*`#]/);

  // skrót Alt+Shift+M (komenda tła → sygnał w storage.session → panel zaczyna słuchać); klik kończy wypowiedź
  const sw = await pracownik();
  await sw.evaluate(() => globalThis.__tooE2E.naKomende('rozmowa-glosowa'));
  await expect(panel.locator('#stan-glosu')).toHaveText('Słucham…', { timeout: 10_000 });
  await panel.waitForTimeout(1_500); // nagranie trwa (zatrzymanie w pierwszych 250 ms daje puste nagranie — komunikat „Nie usłyszano”)
  if ((await mikrofon.getAttribute('data-stan')) === 'sluchanie') await mikrofon.click(); // ręczny koniec wypowiedzi
  await expect(panel.locator('.wiad--uz')).toHaveCount(2, { timeout: 20_000 });
  await expect(panel.locator('#stan-glosu')).toBeEmpty({ timeout: 30_000 });
  expect(zadaniaRozpoznania).toHaveLength(2);
  expect(bledy).toEqual([]);
  await panel.close();
});

test('głos: odmowa zgody, brak mikrofonu i karta zgody w panelu bez okna pytania', async () => {
  // atrapa błędów getUserMedia w panelu (prawdziwa przeglądarka z --use-fake-ui zgodę przyznaje); kolejne wywołania przechodzą
  const panel = await kontekst.newPage();
  await panel.addInitScript(() => {
    const bledy = JSON.parse(sessionStorage.getItem('e2e-bledy') ?? '[]');
    const oryginal = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (o) => {
      const b = window.__e2eBledy?.shift();
      return b ? Promise.reject(new DOMException('e2e', b)) : oryginal(o);
    };
    const zapytanie = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (o) => (o.name === 'microphone' && window.__e2eZgoda ? Promise.resolve({ state: window.__e2eZgoda }) : zapytanie(o));
    window.__e2eBledy = bledy;
  });
  await podepnijGlos(panel);
  await panel.setViewportSize({ width: 380, height: 760 });
  await panel.goto(`chrome-extension://${idRozszerzenia}/panel.html`);
  await zalogujJesliTrzeba(panel);
  const mikrofon = panel.locator('#mikrofon');

  await panel.evaluate(() => { window.__e2eBledy = ['NotAllowedError']; window.__e2eZgoda = 'denied'; });
  await mikrofon.click();
  await expect(panel.locator('#toast')).toContainText('Brak zgody na mikrofon.');
  await expect(panel.locator('#toast')).toContainText('ustawieniach witryny Danaco Too');
  await expect(mikrofon).toHaveAttribute('data-stan', 'bezczynny');
  await zrzut(panel, 'chromium-glos-brak-zgody');

  await panel.evaluate(() => { window.__e2eBledy = ['NotFoundError']; window.__e2eZgoda = 'granted'; });
  await mikrofon.click();
  await expect(panel.locator('#toast')).toContainText('Nie znaleziono mikrofonu.');
  await zrzut(panel, 'chromium-glos-brak-mikrofonu');

  // panel boczny Chromium nie pokazuje pytania (stan „prompt”) → karta zgody; po zgodzie panel sam zaczyna słuchać
  await panel.evaluate(() => { window.__e2eBledy = ['NotAllowedError']; window.__e2eZgoda = 'prompt'; });
  const nowaKarta = kontekst.waitForEvent('page');
  await mikrofon.click();
  await expect(panel.locator('#toast')).toContainText('Potrzebna zgoda na mikrofon.');
  const zgoda = await nowaKarta;
  await zgoda.waitForLoadState();
  expect(zgoda.url()).toBe(`chrome-extension://${idRozszerzenia}/consent.html`);
  await expect(zgoda.getByRole('heading', { name: 'Zgoda na mikrofon' })).toBeVisible();
  await zgoda.setViewportSize({ width: 720, height: 520 });
  await zrzut(zgoda, 'chromium-glos-karta-zgody');
  const zamknieta = zgoda.waitForEvent('close');
  await zgoda.getByRole('button', { name: 'Zezwól na mikrofon' }).click();
  await expect(zgoda.getByText(/Zgoda udzielona/)).toBeVisible();
  await zamknieta;
  await expect(panel.locator('#stan-glosu')).toHaveText('Słucham…', { timeout: 10_000 });
  await mikrofon.click(); // koniec wypowiedzi
  await expect(panel.locator('#stan-glosu')).not.toHaveText('Słucham…');
  await panel.evaluate(() => globalThis.__tooPanelE2E.glos()?.anuluj());
  await panel.close();
});

test('okno odłączone: chrome.windows.create typu popup, zapamiętane położenie i rozmiar, ponowne otwarcie', async () => {
  const panel = await otworzPanel();
  const sw = await pracownik();

  const nowe = kontekst.waitForEvent('page');
  await panel.getByRole('button', { name: 'Odłącz panel do okna' }).click();
  const okno = await nowe;
  await okno.waitForLoadState();
  expect(okno.url()).toBe(`chrome-extension://${idRozszerzenia}/panel.html?okno=1`);
  await expect(okno).toHaveTitle('Danaco Too — okno rozmowy');
  await expect(okno.getByRole('button', { name: 'Wróć do panelu bocznego' })).toBeVisible();
  await expect(okno.locator('#stan')).toHaveText('Połączono', { timeout: 15_000 });
  await expect(okno.locator('#mikrofon')).toBeVisible();

  const idOkna = await sw.evaluate(async () => (await chrome.storage.session.get('too-okno-id'))['too-okno-id']);
  expect(typeof idOkna).toBe('number');
  const info = await sw.evaluate((id) => chrome.windows.get(id), idOkna);
  expect(info.type).toBe('popup');

  // przesunięcie i zmiana rozmiaru (np. na drugi monitor) → zapis położenia w storage.local
  await sw.evaluate((id) => chrome.windows.update(id, { left: 140, top: 60, width: 460, height: 700 }), idOkna);
  await expect.poll(async () => sw.evaluate(async () => (await chrome.storage.local.get('too-okno-polozenie'))['too-okno-polozenie']), { timeout: 10_000 })
    .toMatchObject({ width: 460, height: 700 });
  await zrzut(okno, 'chromium-okno-odlaczone');

  // ponowne odłączenie przy otwartym oknie tylko je wysuwa (bez drugiego okna)
  await panel.getByRole('button', { name: 'Odłącz panel do okna' }).click();
  expect(await sw.evaluate(async () => (await chrome.windows.getAll({ windowTypes: ['popup'] })).length)).toBe(1);

  // zamknięcie i ponowne otwarcie: okno wraca z zapamiętanym rozmiarem
  const zamkniete = okno.waitForEvent('close');
  await sw.evaluate((id) => chrome.windows.remove(id), idOkna);
  await zamkniete;
  await expect.poll(async () => sw.evaluate(async () => (await chrome.storage.session.get('too-okno-id'))['too-okno-id'] ?? null)).toBeNull();
  const zapisane = await sw.evaluate(async () => (await chrome.storage.local.get('too-okno-polozenie'))['too-okno-polozenie']);
  await panel.evaluate(() => {
    const oryginal = chrome.windows.create.bind(chrome.windows);
    chrome.windows.create = (dane) => { window.__utworzOkno = dane; return oryginal(dane); };
  });
  const drugie = kontekst.waitForEvent('page');
  await panel.getByRole('button', { name: 'Odłącz panel do okna' }).click();
  const okno2 = await drugie;
  await okno2.waitForLoadState();
  // parametry okna = zapamiętane położenie i rozmiar (tryb bezgłowy sam rozmiaru okien nie odtwarza — sprawdzane są parametry)
  const parametry = await panel.evaluate(() => window.__utworzOkno);
  expect(parametry).toEqual({ url: `chrome-extension://${idRozszerzenia}/panel.html?okno=1`, type: 'popup', focused: true, ...zapisane });
  expect(zapisane).toMatchObject({ width: 460, height: 700 });
  await okno2.close();
  await panel.close();
});
