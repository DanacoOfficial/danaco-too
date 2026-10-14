// E2E klienta webowego (Playwright, Chromium): parowanie → rozmowa ze strumieniem → trwałość tożsamości → widoki → offline.
// Środowisko: atrapa rdzenia mock-core (zdrowie) + serwer-atrapy.mjs (trasy podpisane Ed25519). Uruchomienie: node e2e.cjs <port> <wyniki>
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { uruchomSerwer } = require('./pomocnik.cjs');

const [port, wyniki] = [process.argv[2] ?? '4599', process.argv[3] ?? '.'];
const kroki = [];
async function krok(nazwa, praca) {
  const start = Date.now();
  try {
    await praca();
    kroki.push({ nazwa, wynik: 'ok', ms: Date.now() - start });
    console.log(`OK   ${nazwa}`);
  } catch (e) {
    kroki.push({ nazwa, wynik: 'błąd', komunikat: String(e && e.message ? e.message : e), ms: Date.now() - start });
    console.log(`FAIL ${nazwa}: ${e && e.message ? e.message : e}`);
    throw e;
  }
}

(async () => {
  const serwer = await uruchomSerwer({ dist: path.resolve(__dirname, '../../dist'), port });
  const przegladarka = await chromium.launch();
  const kontekst = await przegladarka.newContext({ viewport: { width: 1360, height: 820 }, locale: 'pl-PL' });
  const strona = await kontekst.newPage();
  const bledy = [];
  strona.on('pageerror', (e) => bledy.push(String(e)));
  strona.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) bledy.push(m.text()); });
  const adres = `http://127.0.0.1:${port}/`;
  let kodZakonczony = 0;
  try {
    await krok('ekran parowania opisuje, kto zatwierdza kod', async () => {
      await strona.goto(adres);
      await strona.waitForSelector('#kod');
      const tekst = await strona.locator('.too-parowanie').innerText();
      assert.match(tekst, /Danaco Official zatwierdza parowanie/);
      assert.match(tekst, /danaco_too\.admin pair/);
    });
    await krok('zły kod pokazuje błąd i nie loguje', async () => {
      await strona.fill('#kod', 'ZLYKOD0000');
      await strona.click('#przycisk-parowania');
      await strona.waitForSelector('#blad-parowania .too-blad');
      assert.match(await strona.locator('#blad-parowania').innerText(), /nieprawidłowy lub został już użyty/);
      assert.equal(await strona.locator('.too-szyna').count(), 0);
    });
    await krok('poprawny kod paruje urządzenie (klucz Ed25519, podpis rejestracji)', async () => {
      await strona.fill('#kod', 'ABCDE-23456');
      await strona.click('#przycisk-parowania');
      await strona.waitForSelector('.too-szyna');
      await strona.waitForSelector('text=Połączono');
    });
    await krok('panel „Teraz” pokazuje wersję z mock-core', async () => {
      await strona.waitForSelector('#panel-teraz :text("0.2.0")');
    });
    await krok('odpowiedź przychodzi strumieniowo (fragmenty rosną)', async () => {
      await strona.fill('#pole', 'Dzień dobry');
      await strona.press('#pole', 'Enter');
      const odp = strona.locator('.too-banka--as .too-as-tekst').last();
      await odp.waitFor();
      const dlugosci = new Set();
      for (let i = 0; i < 200; i++) {
        dlugosci.add((await odp.innerText()).length);
        if ((await odp.innerText()).includes('przesyłana strumieniem fragment po fragmencie.')) break;
        await strona.waitForTimeout(15);
      }
      assert.ok(dlugosci.size >= 3, `oczekiwano kilku etapów odpowiedzi, było ${dlugosci.size}`);
      assert.match(await odp.innerText(), /Rozumiem: „Dzień dobry”/);
    });
    await krok('po odświeżeniu tożsamość i historia rozmowy zostają', async () => {
      await strona.reload();
      await strona.waitForSelector('.too-szyna');
      await strona.waitForSelector('.too-banka--uz:has-text("Dzień dobry")');
      assert.equal(await strona.locator('#kod').count(), 0);
    });
    await krok('widok decyzji: karta, polecenie do sesji, zakładka agentów', async () => {
      await strona.click('.too-szyna a[data-ekran=decyzje]');
      await strona.waitForSelector('article:has-text("Wybór bazy dla modułu pamięci")');
      await strona.click('[data-pokaz]');
      await strona.waitForSelector('text=nadzor-akceptuj 4');
      await strona.click('[data-tab=agenci]');
      await strona.waitForSelector('article:has-text("Budowa klienta Android")');
    });
    await krok('ustawienia: poziomy autonomii widoczne, urządzenie browser tylko do odczytu', async () => {
      await strona.click('.too-szyna a[data-ekran=ustawienia]');
      await strona.waitForSelector('[data-kategoria="osobiste"][data-poziom="1"][aria-pressed=true]');
      assert.equal(await strona.locator('[data-kategoria="osobiste"][data-poziom="2"]').isDisabled(), true);
      await strona.waitForFunction(() => /[0-9a-f]{4} [0-9a-f]{4}/.test(document.querySelector('#odcisk')?.textContent ?? ''));
    });
    await krok('historia i dziennik wczytują dane z rdzenia', async () => {
      await strona.click('.too-szyna a[data-ekran=historia]');
      await strona.waitForSelector('.too-wiersz');
      await strona.click('.too-szyna a[data-ekran=dziennik]');
      await strona.waitForSelector('.too-dz:has-text("chat.message")');
    });
    await krok('sekcja „Aplikacje” pokazuje listę z latest.json z linkami do pobrania', async () => {
      await strona.click('.too-szyna a[data-ekran=aplikacje]');
      await strona.waitForSelector('article:has-text("Android (APK)")');
      const linki = await strona.locator('a[download]').evaluateAll((e) => e.map((a) => a.getAttribute('href')));
      assert.deepEqual(linki, ['/releases/danaco-too-0.1.0-c2.apk', '/releases/Danaco-Too_0.1.0_x64-setup.exe', '/releases/danaco-too-extension-0.1.0.zip']);
    });
    await krok('klawiatura: Tab dociera do pola wiadomości, fokus jest widoczny', async () => {
      await strona.click('.too-szyna a[data-ekran=rozmowa]');
      await strona.waitForSelector('#pole');
      await strona.focus('.too-szyna a[data-ekran=rozmowa]');
      for (let i = 0; i < 12; i++) {
        await strona.keyboard.press('Tab');
        if (await strona.evaluate(() => document.activeElement?.id === 'pole')) break;
      }
      assert.equal(await strona.evaluate(() => document.activeElement?.id), 'pole');
      const kontur = await strona.evaluate(() => getComputedStyle(document.activeElement).boxShadow);
      assert.notEqual(kontur, 'none');
    });
    await krok('brak połączenia: pasek offline, wiadomość czeka i wychodzi po powrocie sieci', async () => {
      await kontekst.setOffline(true);
      await strona.fill('#pole', 'Wiadomość offline');
      await strona.press('#pole', 'Enter');
      await strona.waitForSelector('.too-banka--uz:has-text("Nie wysłano")');
      await strona.waitForSelector('[role=alert]:has-text("Brak połączenia z rdzeniem")');
      await kontekst.setOffline(false);
      await strona.click('[data-ponow]');
      await strona.waitForSelector('.too-banka--as:has-text("Wiadomość offline")', { timeout: 15000 });
    });
    await krok('brak błędów w konsoli przeglądarki', async () => {
      assert.deepEqual(bledy, []);
    });
  } catch {
    kodZakonczony = 1;
    await strona.screenshot({ path: path.join(wyniki, 'e2e-blad.png') }).catch(() => undefined);
  } finally {
    await strona.screenshot({ path: path.join(wyniki, 'e2e-koniec.png') }).catch(() => undefined);
    await przegladarka.close();
    serwer.stop();
    require('node:fs').writeFileSync(path.join(wyniki, 'e2e-wynik.json'), JSON.stringify({ kroki, bledyKonsoli: bledy }, null, 2));
    console.log(`E2E: ${kroki.filter((k) => k.wynik === 'ok').length}/${kroki.length} kroków OK`);
  }
  process.exit(kodZakonczony);
})();
