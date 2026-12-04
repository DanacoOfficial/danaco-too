// Zrzuty ekranów klienta wobec atrapy (narzędzie do oceny wyglądu, nie test): node screenshots.cjs <port> <katalog>
const { chromium } = require('playwright');
const path = require('node:path');
const { uruchomSerwer } = require('./helper.cjs');
const [port, katalog, mockSkrypt] = [process.argv[2], process.argv[3], process.argv[4]];

(async () => {
  const serwer = await uruchomSerwer({ dist: path.resolve(__dirname, '../../dist'), port, mockSkrypt });
  const przegladarka = await chromium.launch();
  const kontekst = await przegladarka.newContext({ viewport: { width: 1360, height: 820 }, locale: 'pl-PL' });
  const strona = await kontekst.newPage();
  const bledy = [];
  strona.on('pageerror', (e) => bledy.push(String(e)));
  strona.on('console', (m) => { if (m.type() === 'error') bledy.push(m.text()); });
  await strona.goto(`http://127.0.0.1:${port}/app/`);
  await strona.waitForSelector('#kod');
  await strona.screenshot({ path: `${katalog}/01-parowanie.png` });
  await strona.fill('#kod', 'ABCDE-23456');
  await strona.click('#przycisk-parowania');
  await strona.waitForSelector('.too-szyna');
  await strona.waitForSelector('text=Połączono');
  await strona.fill('#pole', 'Pokaż koszty agentów z dzisiaj');
  await strona.press('#pole', 'Enter');
  await strona.waitForSelector('.too-banka--as .too-as-tekst:has-text("przesyłana strumieniem")');
  await strona.waitForTimeout(400);
  await strona.fill('#pole', 'Wstrzymaj go, gdy dojdzie do 8 zł');
  await strona.press('#pole', 'Enter');
  await strona.waitForTimeout(250);
  await strona.screenshot({ path: `${katalog}/02-rozmowa-strumien.png` });
  await strona.waitForTimeout(2500);
  await strona.screenshot({ path: `${katalog}/03-rozmowa.png` });
  for (const ekran of ['historia', 'decyzje', 'dziennik', 'aplikacje', 'ustawienia']) {
    await strona.click(`.too-szyna a[data-ekran=${ekran}]`);
    await strona.waitForTimeout(700);
    await strona.screenshot({ path: `${katalog}/04-${ekran}.png` });
  }
  await strona.click('[data-akcja=motyw]');
  await strona.click('.too-szyna a[data-ekran=rozmowa]');
  await strona.waitForTimeout(500);
  await strona.screenshot({ path: `${katalog}/05-rozmowa-jasny.png` });
  await strona.setViewportSize({ width: 390, height: 780 });
  await strona.waitForTimeout(300);
  await strona.screenshot({ path: `${katalog}/06-telefon.png` });
  console.log('bledy konsoli:', JSON.stringify(bledy));
  await przegladarka.close();
  serwer.stop();
})().catch((e) => { console.error(e); process.exit(1); });
