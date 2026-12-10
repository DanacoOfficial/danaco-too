// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/e2e/a11y.cjs
// Responsibility:   Audits the accessibility of the web client screens with axe-core.
// Dependencies:     playwright, axe-core (from the @axe-core/cli package of the program catalog)
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl

// Audyt dostępności klienta webowego silnikiem axe-core wobec mock-core: ekran parowania i każdy ekran po sparowaniu,
// w motywie jasnym i ciemnym (wybór motywu zapisany w localStorage pod kluczem too-theme) oraz w układzie szerokim i wąskim. Naruszenia reguł WCAG 2.0 do 2.2 poziomów A i AA kończą skrypt
// kodem 1; naruszenia reguł dobrych praktyk są tylko wypisywane.
// Uruchomienie: node a11y.cjs <port> <katalog-wyników>
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helper.cjs');

const [port, results] = [process.argv[2] ?? '4598', process.argv[3] ?? '.'];
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SCREENS = ['conversation', 'context', 'messages', 'memory', 'decisions', 'history', 'apps', 'settings', 'more'];
const VIEWPORTS = { wide: { width: 1360, height: 820 }, narrow: { width: 390, height: 844 } };

/** Zwraca ścieżkę pliku silnika axe-core z katalogów modułów Node (NODE_PATH) albo z DANACO_TOO_AXE_CORE. */
function axeSource() {
  const candidates = [process.env.DANACO_TOO_AXE_CORE ?? ''];
  for (const base of (process.env.NODE_PATH ?? '').split(path.delimiter)) {
    if (base) candidates.push(path.join(base, '@axe-core', 'cli', 'node_modules', 'axe-core', 'axe.min.js'), path.join(base, 'axe-core', 'axe.min.js'));
  }
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('Brak axe-core: ustaw DANACO_TOO_AXE_CORE na plik axe.min.js albo dodaj katalog z modułami do NODE_PATH');
  return fs.readFileSync(found, 'utf8');
}

(async () => {
  const source = axeSource();
  const server = await startServer({ dist: path.resolve(__dirname, '../../dist'), port });
  const browser = await chromium.launch();
  const wcag = [];
  const advice = [];
  let checked = 0;
  const audit = async (page, label) => {
    await page.evaluate(source);
    const report = await page.evaluate(async (tags) => {
      const all = await window.axe.run(document, { runOnly: { type: 'tag', values: [...tags, 'best-practice'] }, resultTypes: ['violations'] });
      return all.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, tags: v.tags, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
    }, WCAG_TAGS);
    checked += 1;
    for (const v of report) {
      const isWcag = v.tags.some((t) => WCAG_TAGS.includes(t));
      (isWcag ? wcag : advice).push({ label, ...v });
    }
  };
  try {
    for (const [viewName, size] of Object.entries(VIEWPORTS)) {
      for (const scheme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport: size, colorScheme: scheme, locale: 'pl-PL' });
        await context.addInitScript((choice) => { localStorage.setItem('too-theme', choice); }, scheme);
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${port}/app/`);
        await page.waitForSelector('#code');
        await audit(page, `parowanie/${viewName}/${scheme}`);
        await page.fill('#code', 'ABCDE-23456');
        await page.click('#button-pairing');
        await page.waitForSelector('#bar-state[data-transport=ws], .app-bottom', { state: 'attached' });
        await page.waitForSelector('#screen-root');
        for (const screen of SCREENS) {
          await page.evaluate((h) => { location.hash = h; }, `#/${screen}`);
          await page.waitForTimeout(350);
          await audit(page, `${screen}/${viewName}/${scheme}`);
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.stop();
  }
  fs.mkdirSync(results, { recursive: true });
  fs.writeFileSync(path.join(results, 'a11y.json'), JSON.stringify({ checked, wcag, advice }, null, 2));
  const line = (v) => `  ${v.label}: ${v.id} [${v.impact}] ${v.help} → ${v.nodes.join(' | ')}`;
  console.log(`Sprawdzono widoków: ${checked}; naruszenia WCAG: ${wcag.length}; uwagi dobrych praktyk: ${advice.length}`);
  for (const v of wcag) console.log(`FAIL${line(v)}`);
  for (const v of advice) console.log(`INFO${line(v)}`);
  process.exit(wcag.length === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
