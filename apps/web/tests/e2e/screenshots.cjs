// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/e2e/screenshots.cjs
// Responsibility:   Implements screenshots.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl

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
  await page.waitForSelector('#code');
  await page.screenshot({ path: `${directory}/01-pairing.png` });
  await page.fill('#code', 'ABCDE-23456');
  await page.click('#button-pairing');
  await page.waitForSelector('.too-side');
  await page.waitForSelector('text=Połączono');
  await page.fill('#field', 'Pokaż koszty agentów z dzisiaj');
  await page.press('#field', 'Enter');
  await page.waitForSelector('.too-message--assistant .app-answer-text:has-text("przesyłana strumieniem")');
  await page.waitForTimeout(400);
  await page.fill('#field', 'Wstrzymaj go, gdy dojdzie do 8 zł');
  await page.press('#field', 'Enter');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${directory}/02-conversation-stream.png` });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${directory}/03-conversation.png` });
  for (const appScreen of ['history', 'decisions', 'log', 'apps', 'settings']) {
    await page.click(`.too-side a[data-screen=${appScreen}]`);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${directory}/04-${appScreen}.png` });
  }
  await page.click('[data-action=theme]');
  await page.click('.too-side a[data-screen=conversation]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${directory}/05-conversation-light.png` });
  await page.setViewportSize({ width: 390, height: 780 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${directory}/06-phone.png` });
  console.log('błędy konsoli:', JSON.stringify(errors));
  await browser.close();
  server.stop();
})().catch((e) => { console.error(e); process.exit(1); });

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
