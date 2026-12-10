// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/tests/e2e/voice-window.spec.mjs
// Responsibility:   Implements voice-window.spec.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl

// E2E Chromium: rozmowa głosowa w panelu (atrapa mikrofonu --use-fake-device-for-media-stream z plikiem WAV: ton, potem
// cisza — koniec wypowiedzi wykrywa VAD), rozpoznanie i synteza przez trasy rdzenia (voice.stt, voice.tts), skrót
// Alt+Shift+M, odmowa i karta zgody na mikrofon, odłączenie panelu do okna (chrome.windows.create, zapamiętane położenie).
// Trasy /api/voice/* przechwytuje Playwright: żądanie rozpoznania jest najpierw przekazywane do atrapy rdzenia, która
// sprawdza podpis Ed25519 nad bajtami nagrania (401 = podpis odrzucony; inaczej przyjęty), potem test zwraca transkrypcję.
import { test, expect, chromium } from '@playwright/test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { appDirectory, screenshotDirectory, CODE, startStubs, buildE2E } from './environment.mjs';

const QUESTION = 'Jaka jest pogoda w Warszawie?';
let stop;
let tmp;
let context;
let extensionId;
const recognitionTasks = [];
const synthesisTasks = [];

/** WAV PCM 16-bit mono 48 kHz: [sekundy, amplituda, częstotliwość] kolejnych odcinków. */
function wav(segments, frequency = 48_000) {
  const samples = segments.flatMap(([s, a, f]) => Array.from({ length: Math.round(s * frequency) }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / frequency)));
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((p, i) => data.writeInt16LE(Math.round(p * 32767), i * 2));
  const n = Buffer.alloc(44);
  n.write('RIFF', 0); n.writeUInt32LE(36 + data.length, 4); n.write('WAVE', 8); n.write('fmt ', 12);
  n.writeUInt32LE(16, 16); n.writeUInt16LE(1, 20); n.writeUInt16LE(1, 22); n.writeUInt32LE(frequency, 24);
  n.writeUInt32LE(frequency * 2, 28); n.writeUInt16LE(2, 32); n.writeUInt16LE(16, 34); n.write('data', 36); n.writeUInt32LE(data.length, 40);
  return Buffer.concat([n, data]);
}

async function screenshot(page, name) {
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  await page.screenshot({ path: path.join(screenshotDirectory, `${name}.png`) });
}

async function worker() {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
}

/** Trasy głosu: rozpoznanie (po sprawdzeniu podpisu przez atrapę) i synteza (krótki dźwięk WAV). */
async function attachVoice(page) {
  await page.route('**/api/voice/recognize**', async (route) => {
    const z = route.request();
    const fromStub = await route.fetch(); // atrapa weryfikuje podpis nad ciałem binarnym: 401 = zły podpis
    recognitionTasks.push({ address: z.url(), headers: z.headers(), bytes: z.postDataBuffer()?.length ?? 0, stubStatus: fromStub.status() });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: QUESTION, language: 'pl-PL', segments: 1, confidence: 0.93 }) });
  });
  await page.route('**/api/voice/synthesize', async (route) => {
    synthesisTasks.push(route.request().postDataJSON());
    const sound = wav([[1.6, 0.2, 330]], 24_000);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ audio: sound.toString('base64'), mimeType: 'audio/wav', bytes: sound.length }) });
  });
}

/** Logowanie kodem atrapy, gdy profil jest świeży (po błędzie testu Playwright startuje nowy proces i nowy profil). */
async function loginIfNeeded(panel) {
  const code = panel.getByLabel('Kod parowania');
  await expect(code.or(panel.locator('#microphone'))).toBeVisible({ timeout: 10_000 });
  if (await code.isVisible()) {
    await code.fill(CODE);
    await panel.getByRole('button', { name: 'Zaloguj się' }).click();
  }
  await expect(panel.locator('#state')).toHaveText('Połączono', { timeout: 15_000 });
}

async function openPanel(size = { width: 380, height: 760 }) {
  const panel = await context.newPage();
  await attachVoice(panel);
  await panel.setViewportSize(size);
  await panel.goto(`chrome-extension://${extensionId}/panel.html`);
  await loginIfNeeded(panel);
  return panel;
}

test.beforeAll(async () => {
  buildE2E();
  stop = await startStubs();
  const directory = path.join(appDirectory, 'dist-e2e', 'chromium');
  tmp = mkdtempSync(path.join(tmpdir(), 'too-glos-'));
  const wavFile = path.join(tmp, 'wypowiedz.wav');
  writeFileSync(wavFile, wav([[0.4, 0, 0], [1.4, 0.35, 220], [4, 0, 0]])); // plik w pętli: ton 1,4 s co 5,8 s
  context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium',
    headless: true,
    locale: 'pl-PL',
    timezoneId: 'Europe/Warsaw',
    args: [
      `--disable-extensions-except=${directory}`, `--load-extension=${directory}`,
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wavFile}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  extensionId = new URL((await worker()).url()).host;
});

test.afterAll(async () => {
  await context?.close();
  await stop?.();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

test('manifest: skrót rozmowy głosowej Alt+Shift+M, odczyt dźwięku z blob:', async () => {
  const sw = await worker();
  const shortcuts = await sw.evaluate(() => chrome.commands.getAll());
  expect(Object.fromEntries(shortcuts.map((k) => [k.name, k.shortcut]))).toMatchObject({ 'conversation-voice': 'Alt+Shift+M' });
  const m = await sw.evaluate(() => chrome.runtime.getManifest());
  expect(m.content_security_policy.extension_pages).toContain('media-src blob:;');
});

test('głos: mikrofon w panelu, VAD, rozpoznanie przez rdzeń, wiadomość, odczyt odpowiedzi, skrót klawiaturowy', async () => {
  const panel = await openPanel();
  const errors = [];
  panel.on('pageerror', (e) => errors.push(String(e)));
  await expect(panel.getByText('rozmowa głosowa')).toBeVisible();

  const microphone = panel.locator('#microphone');
  await expect(microphone).toHaveAttribute('aria-label', 'Rozmowa głosowa');
  await expect(microphone).toHaveAttribute('title', 'Rozmowa głosowa (Alt+Shift+M)');
  await screenshot(panel, 'chromium-voice-ready');
  await microphone.click();
  await expect(panel.locator('#state-voice')).toHaveText('Słucham…');
  await expect(microphone).toHaveAttribute('aria-label', 'Zakończ wypowiedź');
  await expect(microphone).toHaveAttribute('aria-pressed', 'true');
  await screenshot(panel, 'chromium-voice-listening');

  // koniec wypowiedzi sam (cisza po tonie) → rozpoznanie → wiadomość użytkownika → odpowiedź → odczyt
  await expect(panel.locator('.message--user').last()).toContainText(QUESTION, { timeout: 20_000 });
  const answer = panel.locator('.message--assistant').last();
  await expect(answer.locator('.message__text')).toContainText(`Rozumiem: „${QUESTION}”`, { timeout: 15_000 });
  await expect(panel.locator('#state-voice')).toHaveText('Odczytuję odpowiedź…', { timeout: 10_000 });
  await expect(microphone).toHaveAttribute('aria-label', 'Przerwij odczyt');
  await screenshot(panel, 'chromium-voice-readout');
  await expect(panel.locator('#state-voice')).toBeEmpty({ timeout: 15_000 });
  await expect(microphone).toHaveAttribute('aria-label', 'Rozmowa głosowa');
  await screenshot(panel, 'chromium-voice-after-conversation');

  expect(recognitionTasks).toHaveLength(1);
  const [stt] = recognitionTasks;
  expect(stt.address).toMatch(/\/api\/voice\/recognize\?codec=WEBM_OPUS&frequency=48000$/);
  expect(stt.headers['content-type']).toBe('audio/webm');
  expect(stt.headers['x-too-signature']).toBeTruthy();
  expect(stt.bytes).toBeGreaterThan(2_000);
  expect([401, 403]).not.toContain(stt.stubStatus); // podpis nad bajtami nagrania przyjęty (dalej atrapa trasy nie zna)
  expect(synthesisTasks).toHaveLength(1);
  expect(synthesisTasks[0].text).toContain(`Rozumiem: „${QUESTION}”`);
  expect(synthesisTasks[0].text).not.toMatch(/[*`#]/);

  // skrót Alt+Shift+M (komenda tła → sygnał w storage.session → panel zaczyna słuchać); klik kończy wypowiedź
  const sw = await worker();
  await sw.evaluate(() => globalThis.__tooE2E.onCommand('conversation-voice'));
  await expect(panel.locator('#state-voice')).toHaveText('Słucham…', { timeout: 10_000 });
  await panel.waitForTimeout(1_500); // nagranie trwa (zatrzymanie w pierwszych 250 ms daje puste nagranie — komunikat „Nie usłyszano”)
  if ((await microphone.getAttribute('data-state')) === 'listening') await microphone.click(); // ręczny koniec wypowiedzi
  await expect(panel.locator('.message--user')).toHaveCount(2, { timeout: 20_000 });
  await expect(panel.locator('#state-voice')).toBeEmpty({ timeout: 30_000 });
  expect(recognitionTasks).toHaveLength(2);
  expect(errors).toEqual([]);
  await panel.close();
});

test('głos: odmowa zgody, brak mikrofonu i karta zgody w panelu bez okna pytania', async () => {
  // atrapa błędów getUserMedia w panelu (prawdziwa przeglądarka z --use-fake-ui zgodę przyznaje); kolejne wywołania przechodzą
  const panel = await context.newPage();
  await panel.addInitScript(() => {
    const errors = JSON.parse(sessionStorage.getItem('e2e-errors') ?? '[]');
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (o) => {
      const b = window.__e2eErrors?.shift();
      return b ? Promise.reject(new DOMException('e2e', b)) : original(o);
    };
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (o) => (o.name === 'microphone' && window.__e2eConsent ? Promise.resolve({ state: window.__e2eConsent }) : query(o));
    window.__e2eErrors = errors;
  });
  await attachVoice(panel);
  await panel.setViewportSize({ width: 380, height: 760 });
  await panel.goto(`chrome-extension://${extensionId}/panel.html`);
  await loginIfNeeded(panel);
  const microphone = panel.locator('#microphone');

  await panel.evaluate(() => { window.__e2eErrors = ['NotAllowedError']; window.__e2eConsent = 'denied'; });
  await microphone.click();
  await expect(panel.locator('#toast')).toContainText('Brak zgody na mikrofon.');
  await expect(panel.locator('#toast')).toContainText('ustawieniach witryny Danaco Too');
  await expect(microphone).toHaveAttribute('data-state', 'idle');
  await screenshot(panel, 'chromium-voice-none-consents');

  await panel.evaluate(() => { window.__e2eErrors = ['NotFoundError']; window.__e2eConsent = 'granted'; });
  await microphone.click();
  await expect(panel.locator('#toast')).toContainText('Nie znaleziono mikrofonu.');
  await screenshot(panel, 'chromium-voice-none-microphone');

  // panel boczny Chromium nie pokazuje pytania (stan „prompt”) → karta zgody; po zgodzie panel sam zaczyna słuchać
  await panel.evaluate(() => { window.__e2eErrors = ['NotAllowedError']; window.__e2eConsent = 'prompt'; });
  const newTab = context.waitForEvent('page');
  await microphone.click();
  await expect(panel.locator('#toast')).toContainText('Potrzebna zgoda na mikrofon.');
  const consent = await newTab;
  await consent.waitForLoadState();
  expect(consent.url()).toBe(`chrome-extension://${extensionId}/consent.html`);
  await expect(consent.getByRole('heading', { name: 'Zgoda na mikrofon' })).toBeVisible();
  await consent.setViewportSize({ width: 720, height: 520 });
  await screenshot(consent, 'chromium-voice-card-consents');
  const closed = consent.waitForEvent('close');
  await consent.getByRole('button', { name: 'Zezwól na mikrofon' }).click();
  await expect(consent.getByText(/Zgoda udzielona/)).toBeVisible();
  await closed;
  await expect(panel.locator('#state-voice')).toHaveText('Słucham…', { timeout: 10_000 });
  await microphone.click(); // koniec wypowiedzi
  await expect(panel.locator('#state-voice')).not.toHaveText('Słucham…');
  await panel.evaluate(() => globalThis.__tooPanelE2E.voice()?.cancel());
  await panel.close();
});

test('okno odłączone: chrome.windows.create typu popup, zapamiętane położenie i rozmiar, ponowne otwarcie', async () => {
  const panel = await openPanel();
  const sw = await worker();

  const fresh = context.waitForEvent('page');
  await panel.getByRole('button', { name: 'Odłącz panel do okna' }).click();
  const appWindow = await fresh;
  await appWindow.waitForLoadState();
  expect(appWindow.url()).toBe(`chrome-extension://${extensionId}/panel.html?window=1`);
  await expect(appWindow).toHaveTitle('Danaco Too — okno rozmowy');
  await expect(appWindow.getByRole('button', { name: 'Wróć do panelu bocznego' })).toBeVisible();
  await expect(appWindow.locator('#state')).toHaveText('Połączono', { timeout: 15_000 });
  await expect(appWindow.locator('#microphone')).toBeVisible();

  const windowId = await sw.evaluate(async () => (await chrome.storage.session.get('too-window-id'))['too-window-id']);
  expect(typeof windowId).toBe('number');
  const info = await sw.evaluate((id) => chrome.windows.get(id), windowId);
  expect(info.type).toBe('popup');

  // przesunięcie i zmiana rozmiaru (np. na drugi monitor) → zapis położenia w storage.local
  await sw.evaluate((id) => chrome.windows.update(id, { left: 140, top: 60, width: 460, height: 700 }), windowId);
  await expect.poll(async () => sw.evaluate(async () => (await chrome.storage.local.get('too-window-location'))['too-window-location']), { timeout: 10_000 })
    .toMatchObject({ width: 460, height: 700 });
  await screenshot(appWindow, 'chromium-window-detached');

  // ponowne odłączenie przy otwartym oknie tylko je wysuwa (bez drugiego okna)
  await panel.getByRole('button', { name: 'Odłącz panel do okna' }).click();
  expect(await sw.evaluate(async () => (await chrome.windows.getAll({ windowTypes: ['popup'] })).length)).toBe(1);

  // zamknięcie i ponowne otwarcie: okno wraca z zapamiętanym rozmiarem
  const closed = appWindow.waitForEvent('close');
  await sw.evaluate((id) => chrome.windows.remove(id), windowId);
  await closed;
  await expect.poll(async () => sw.evaluate(async () => (await chrome.storage.session.get('too-window-id'))['too-window-id'] ?? null)).toBeNull();
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get('too-window-location'))['too-window-location']);
  await panel.evaluate(() => {
    const original = chrome.windows.create.bind(chrome.windows);
    chrome.windows.create = (data) => { window.__createWindow = data; return original(data); };
  });
  const second = context.waitForEvent('page');
  await panel.getByRole('button', { name: 'Odłącz panel do okna' }).click();
  const window2 = await second;
  await window2.waitForLoadState();
  // parametry okna = zapamiętane położenie i rozmiar (tryb bezgłowy sam rozmiaru okien nie odtwarza — sprawdzane są parametry)
  const params = await panel.evaluate(() => window.__createWindow);
  expect(params).toEqual({ url: `chrome-extension://${extensionId}/panel.html?window=1`, type: 'popup', focused: true, ...saved });
  expect(saved).toMatchObject({ width: 460, height: 700 });
  await window2.close();
  await panel.close();
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
