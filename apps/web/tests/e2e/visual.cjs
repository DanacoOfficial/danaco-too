// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/e2e/visual.cjs
// Responsibility:   Compares screenshots of the web client screens with the stored baseline.
// Dependencies:     playwright
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl

// Regresja wizualna klienta webowego wobec mock-core: ekran parowania i każdy ekran po sparowaniu w dwóch układach
// (szeroki jasny, wąski ciemny). Zrzuty są porównywane z wzorcami z katalogu baseline/ piksel po pikselu w przeglądarce
// (bez dodatkowych zależności); widok jest błędny, gdy różni się więcej niż 0,3 % pikseli o ponad 24 poziomy kanału
// albo zmienił się rozmiar obrazu. Zmienne elementy (czas, animacje) są wyciszone arkuszem stylów wstrzykniętym przed zrzutem.
// Uruchomienie: node visual.cjs <port> <katalog-wyników> [--update]
// Z opcją --update skrypt zapisuje wzorce zamiast je porównywać; różnice trafiają jako diff-*.png do katalogu wyników.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helper.cjs');

const [port, results] = [process.argv[2] ?? '4597', process.argv[3] ?? '.'];
const UPDATE = process.argv.includes('--update');
const BASELINE = path.resolve(__dirname, 'baseline');
const SCREENS = ['conversation', 'context', 'messages', 'memory', 'decisions', 'history', 'apps', 'settings', 'more'];
const LAYOUTS = [
  { name: 'wide-light', size: { width: 1360, height: 820 }, scheme: 'light' },
  { name: 'narrow-dark', size: { width: 390, height: 844 }, scheme: 'dark' },
];
const MAX_DIFFERENT_SHARE = 0.003;
const CHANNEL_TOLERANCE = 24;
const FREEZE_CSS = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; } time, [data-volatile] { visibility: hidden !important; }';

/** Zwraca udział pikseli różniących się o więcej niż tolerancja kanału albo 1, gdy rozmiary obrazów są różne. */
async function compare(page, expectedBase64, actualBase64) {
  return page.evaluate(async ([a, b, tolerance]) => {
    const load = (data) => new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = `data:image/png;base64,${data}`;
    });
    const [first, second] = await Promise.all([load(a), load(b)]);
    if (first.width !== second.width || first.height !== second.height) return { share: 1, size: false };
    const pixels = (image) => {
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const [x, y] = [pixels(first), pixels(second)];
    let different = 0;
    for (let i = 0; i < x.length; i += 4) {
      if (Math.abs(x[i] - y[i]) > tolerance || Math.abs(x[i + 1] - y[i + 1]) > tolerance || Math.abs(x[i + 2] - y[i + 2]) > tolerance) different += 1;
    }
    return { share: different / (x.length / 4), size: true };
  }, [expectedBase64, actualBase64, CHANNEL_TOLERANCE]);
}

(async () => {
  const server = await startServer({ dist: path.resolve(__dirname, '../../dist'), port });
  const browser = await chromium.launch();
  const comparer = await (await browser.newContext()).newPage();
  fs.mkdirSync(results, { recursive: true });
  fs.mkdirSync(BASELINE, { recursive: true });
  const failures = [];
  let checked = 0;
  const check = async (page, name) => {
    await page.addStyleTag({ content: FREEZE_CSS });
    await page.waitForTimeout(150);
    const png = await page.screenshot();
    const file = path.join(BASELINE, `${name}.png`);
    checked += 1;
    if (UPDATE || !fs.existsSync(file)) {
      if (!UPDATE) failures.push(`${name}: brak wzorca (uruchom z --update)`);
      fs.writeFileSync(file, png);
      return;
    }
    const outcome = await compare(comparer, fs.readFileSync(file).toString('base64'), png.toString('base64'));
    if (outcome.share > MAX_DIFFERENT_SHARE) {
      fs.writeFileSync(path.join(results, `diff-${name}.png`), png);
      failures.push(`${name}: ${outcome.size ? `różnica ${(outcome.share * 100).toFixed(2)} % pikseli` : 'inny rozmiar obrazu'}`);
    }
  };
  try {
    for (const layout of LAYOUTS) {
      const context = await browser.newContext({ viewport: layout.size, colorScheme: layout.scheme, locale: 'pl-PL', timezoneId: 'Europe/Warsaw', reducedMotion: 'reduce' });
      await context.addInitScript((choice) => { localStorage.setItem('too-theme', choice); }, layout.scheme);
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${port}/app/`);
      await page.waitForSelector('#code');
      await check(page, `parowanie-${layout.name}`);
      await page.fill('#code', 'ABCDE-23456');
      await page.click('#button-pairing');
      await page.waitForSelector('#bar-state[data-transport=ws], .app-bottom', { state: 'attached' });
      await page.waitForSelector('#screen-root');
      for (const screen of SCREENS) {
        await page.evaluate((h) => { location.hash = h; }, `#/${screen}`);
        await page.waitForTimeout(450);
        await check(page, `${screen}-${layout.name}`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.stop();
  }
  console.log(`${UPDATE ? 'Zapisano wzorce' : 'Porównano widoków'}: ${checked}; różnice: ${UPDATE ? 0 : failures.length}`);
  for (const f of failures) console.log(`FAIL  ${f}`);
  process.exit(failures.length === 0 || UPDATE ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
