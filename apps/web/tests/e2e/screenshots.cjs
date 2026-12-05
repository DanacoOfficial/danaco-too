// Zrzuty ekranów klienta wobec atrapy (narzędzie do oceny wyglądu, nie test): node screenshots.cjs <port> <katalog>
const { chromium } = require('playwright');
const path = require('node:path');
const { startServer } = require('./helper.cjs');
const [port, directory, mockScript] = [process.argv[2], process.argv[3], process.argv[4]];

(async () => {
  const server = await startServer({ dist: path.resolve(__dirname, '../../dist'), port, mockScript });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1360, height: 820 }, locale: 'pl-PL' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${port}/app/`);
  await page.waitForSelector('#kod');
  await page.screenshot({ path: `${directory}/01-parowanie.png` });
  await page.fill('#kod', 'ABCDE-23456');
  await page.click('#przycisk-parowania');
  await page.waitForSelector('.too-szyna');
  await page.waitForSelector('text=Połączono');
  await page.fill('#pole', 'Pokaż koszty agentów z dzisiaj');
  await page.press('#pole', 'Enter');
  await page.waitForSelector('.too-banka--as .too-as-tekst:has-text("przesyłana strumieniem")');
  await page.waitForTimeout(400);
  await page.fill('#pole', 'Wstrzymaj go, gdy dojdzie do 8 zł');
  await page.press('#pole', 'Enter');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${directory}/02-rozmowa-strumien.png` });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${directory}/03-rozmowa.png` });
  for (const appScreen of ['historia', 'decyzje', 'dziennik', 'aplikacje', 'ustawienia']) {
    await page.click(`.too-szyna a[data-ekran=${appScreen}]`);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${directory}/04-${appScreen}.png` });
  }
  await page.click('[data-akcja=motyw]');
  await page.click('.too-szyna a[data-ekran=rozmowa]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${directory}/05-rozmowa-jasny.png` });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${directory}/06-telefon.png` });
  console.log('bledy konsoli:', JSON.stringify(errors));
  await browser.close();
  server.stop();
})().catch((e) => { console.error(e); process.exit(1); });
