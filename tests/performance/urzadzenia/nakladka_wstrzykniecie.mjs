// Wstrzyknięcie nakładki rozszerzenia <= 150 ms po załadowaniu wyników (mediana z 20 przebiegów), Playwright + Chrome for Testing.
// Szkielet do włączenia po scaleniu fazy „rozszerzenie przeglądarki” (wzorzec: extension/e2e/panel.e2e.mjs Console).
//   node tests/performance/urzadzenia/naklakda_wstrzykniecie.mjs <katalog_rozszerzenia> <url_strony_wynikow>
// Rozszerzenie ustawia performance.mark("too.overlay.injected") w skrypcie treści; strona wyników z atrapą SERP (tests/e2e/atrapy).
import { existsSync } from 'node:fs';

const [katalog, adres] = process.argv.slice(2);
if (!katalog || !existsSync(katalog)) {
  console.log('[POMINIĘTO] brak katalogu rozszerzenia (faza „rozszerzenie przeglądarki”)');
  process.exit(0);
}
let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.log('[POMINIĘTO] brak pakietu playwright');
  process.exit(0);
}
const czasy = [];
for (let i = 0; i < 20; i += 1) {
  const kontekst = await chromium.launchPersistentContext('', {
    headless: false,
    args: [`--disable-extensions-except=${katalog}`, `--load-extension=${katalog}`],
  });
  const strona = await kontekst.newPage();
  await strona.goto(adres, { waitUntil: 'load' });
  const ms = await strona.evaluate(async () => {
    const poczatek = performance.getEntriesByType('navigation')[0].loadEventEnd;
    for (let k = 0; k < 100; k += 1) {
      const znacznik = performance.getEntriesByName('too.overlay.injected')[0];
      if (znacznik) return znacznik.startTime - poczatek;
      await new Promise((r) => setTimeout(r, 10));
    }
    return Infinity;
  });
  czasy.push(ms);
  await kontekst.close();
}
czasy.sort((a, b) => a - b);
const mediana = czasy[Math.floor(czasy.length / 2)];
console.log(`wstrzyknięcie nakładki: mediana ${mediana.toFixed(0)} ms (limit 150 ms)`);
process.exit(mediana <= 150 ? 0 : 1);
