// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           tests/performance/devices/overlay_injection.mjs
// Responsibility:   Implements overlay_injection.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl

// P05: wstrzyknięcie nakładki rozszerzenia <= 150 ms po załadowaniu wyników (mediana z 20 przebiegów), Playwright + Chrome for Testing.
// Wzorzec: extension/e2e/panel.e2e.mjs Console).
//   node tests/performance/devices/overlay_injection.mjs <katalog_rozszerzenia> <url_strony_wynikow>
// Rozszerzenie ustawia performance.mark("too.overlay.injected") w skrypcie treści; strona wyników z atrapą SERP (adres podany w drugim argumencie).
import { existsSync } from 'node:fs';

const [directory, address] = process.argv.slice(2);
if (!directory || !existsSync(directory)) {
  console.log('[POMINIĘTO] brak katalogu rozszerzenia');
  process.exit(0);
}
let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.log('[POMINIĘTO] brak pakietu playwright');
  process.exit(0);
}
const times = [];
for (let i = 0; i < 20; i += 1) {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${directory}`, `--load-extension=${directory}`],
  });
  const page = await context.newPage();
  await page.goto(address, { waitUntil: 'load' });
  const ms = await page.evaluate(async () => {
    const start = performance.getEntriesByType('navigation')[0].loadEventEnd;
    for (let k = 0; k < 100; k += 1) {
      const marker = performance.getEntriesByName('too.overlay.injected')[0];
      if (marker) return marker.startTime - start;
      await new Promise((r) => setTimeout(r, 10));
    }
    return Infinity;
  });
  times.push(ms);
  await context.close();
}
times.sort((a, b) => a - b);
const median = times[Math.floor(times.length / 2)];
console.log(`wstrzyknięcie nakładki: mediana ${median.toFixed(0)} ms (limit 150 ms)`);
process.exit(median <= 150 ? 0 : 1);

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
