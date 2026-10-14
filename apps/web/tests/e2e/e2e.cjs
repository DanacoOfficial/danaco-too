// E2E klienta webowego (Playwright, Chromium): parowanie → rozmowa przez WebSocket → pamięć → kontekst → wiadomości → decyzje → dziennik →
// ustawienia → zapas SSE po utracie /ws → urządzenie pełne: Dostępy (dodaj, sprawdź, odwołaj) → układ mobilny → offline.
// Środowisko: atrapa rdzenia (serwer-atrapy.mjs: prawdziwa weryfikacja podpisów Ed25519, wyzwanie WebSocket i potwierdzeń) + mock-core (zdrowie).
// Uruchomienie: node e2e.cjs <port> <katalog-wyników>
const assert = require('node:assert/strict');
const fs = require('node:fs');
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
  // Ignorowane: odpowiedzi 4xx na zasoby (np. 403 sejfu dla poziomu browser) oraz celowo wywołany błąd uzgodnienia /ws w kroku zapasu SSE.
  strona.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket connection to/.test(m.text())) bledy.push(m.text()); });
  const adres = `http://127.0.0.1:${port}/`;
  const atrapa = async (akcja) => (await fetch(`${adres}__atrapa/${akcja}`)).json();
  const zrzut = (nazwa) => strona.screenshot({ path: path.join(wyniki, `zrzut-${nazwa}.png`) }).catch(() => undefined);
  const idz = async (hash) => { await strona.evaluate((h) => { location.hash = h; }, hash); };
  const HASLO_TAJNE = 'tajne-haslo-e2e-12345';
  let kodZakonczony = 0;
  try {
    await krok('ekran parowania opisuje, skąd wziąć kod; polecenie serwera tylko w „Szczegóły”', async () => {
      await strona.goto(`${adres}app/`);
      await strona.waitForSelector('#kod');
      const tekst = await strona.locator('.too-parowanie').innerText();
      assert.match(tekst, /Jak uzyskać kod/);
      assert.equal(await strona.getAttribute('[data-tryb="pierwsze"]', 'aria-pressed'), 'true', 'nowe urządzenie: domyślnie „Pierwsze urządzenie”');
      assert.match(tekst, /Kod rejestracji/);
      await strona.click('[data-tryb="kolejne"]');
      assert.match(await strona.locator('.too-parowanie').innerText(), /Ustawienia\s→\sUrządzenia/);
      assert.equal(await strona.getAttribute('[data-tryb="kolejne"]', 'aria-pressed'), 'true');
      assert.doesNotMatch(tekst, /danaco_too|Ed25519|\brdze[nń]/);
      assert.match(await strona.locator('.too-parowanie').textContent(), /danaco_too\.admin pair/);
      await zrzut('00-parowanie');
    });
    await krok('system projektowy Too: tokeny --too-*, brak odwołań do cudzej rodziny, ciemny motyw domyślny', async () => {
      const dane = await strona.evaluate(() => {
        const s = getComputedStyle(document.documentElement);
        const wszystkie = [...document.styleSheets].flatMap((a) => { try { return [...a.cssRules].map((r) => r.cssText); } catch { return []; } }).join('\n');
        return { tlo: s.getPropertyValue('--too-tlo').trim(), akcent: s.getPropertyValue('--too-akcent').trim(), motyw: document.documentElement.dataset.theme, nexus: /nexus/i.test(wszystkie + document.documentElement.outerHTML) };
      });
      assert.equal(dane.motyw, 'dark');
      assert.equal(dane.tlo.toUpperCase(), '#0D0F17');
      assert.equal(dane.akcent.toUpperCase(), '#A298FE');
      assert.equal(dane.nexus, false);
    });
    await krok('walidacja: krótki kod i pusta nazwa — komunikaty pod polami, aria-invalid, ognisko na pierwszym polu', async () => {
      await strona.fill('#kod', 'ABC');
      await strona.fill('#nazwa', '');
      await strona.click('#przycisk-parowania');
      await strona.waitForSelector('#kod[aria-invalid=true]');
      assert.equal(await strona.locator('#nazwa').getAttribute('aria-invalid'), 'true');
      assert.match(await strona.locator('#kod-opis').innerText(), /Kod parowania ma 10\s?znaków/);
      assert.match(await strona.locator('#nazwa-opis').innerText(), /Uzupełnij to pole\./);
      assert.equal(await strona.evaluate(() => document.activeElement && document.activeElement.id), 'kod');
      assert.equal(await strona.locator('.app-boczny').count(), 0, 'bez żądania parowania');
      await strona.fill('#kod', 'ABCDE-23456');
      await strona.fill('#nazwa', 'Chrome · Linux');
      await strona.locator('#nazwa').blur();
      assert.equal(await strona.locator('#kod').getAttribute('aria-invalid'), null, 'błąd znika po poprawieniu');
      assert.match(await strona.locator('#kod-opis').innerText(), /jednorazowy/, 'wraca opis pierwotny');
    });
    await krok('ruch: przejście ekranu animowane, przy ograniczonym ruchu bez animacji', async () => {
      const policz = () => strona.evaluate(() => document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).length);
      await strona.evaluate(() => Promise.all(document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition))
        .map((a) => a.finished.catch(() => null)))); // poprzedni krok: sygnały błędów pól jeszcze trwają
      await strona.emulateMedia({ reducedMotion: 'reduce' });
      await strona.fill('#kod', 'ABC');
      await strona.click('#przycisk-parowania');
      assert.equal(await policz(), 0, 'reduced-motion: żadnej animacji WAAPI');
      await strona.emulateMedia({ reducedMotion: 'no-preference' });
      await strona.fill('#kod', 'AB');
      await strona.click('#przycisk-parowania');
      assert.ok(await policz() >= 1, 'sygnał błędu pola animowany');
      await strona.fill('#kod', '');
    });
    await krok('zły kod pokazuje błąd i nie loguje', async () => {
      await strona.fill('#kod', 'ZLYKOD0000');
      await strona.click('#przycisk-parowania');
      await strona.waitForSelector('#blad-parowania .too-komunikat--blad');
      assert.match(await strona.locator('#blad-parowania').innerText(), /Kod jest błędny lub wygasł\.[\s\S]*Poproś o\s?nowy kod/);
      assert.equal(await strona.locator('.app-boczny').count(), 0);
    });
    await krok('poprawny kod paruje urządzenie (klucz Ed25519, podpis rejestracji), poziom browser', async () => {
      await strona.fill('#kod', 'ABCDE-23456');
      await strona.click('#przycisk-parowania');
      await strona.waitForSelector('.app-boczny');
      await strona.waitForSelector('text=Połączono');
    });
    await krok('kanał główny to WebSocket (wyzwanie podpisane kluczem urządzenia), SSE nieużyte', async () => {
      await strona.waitForSelector('#belka-stan[data-transport=ws]');
      const stan = await atrapa('stan');
      assert.ok(stan.polaczenWs >= 1, `połączeń WebSocket: ${stan.polaczenWs}`);
      assert.equal(stan.polaczenSse, 0);
    });
    await krok('panel „Teraz” pokazuje wersję z mock-core', async () => {
      await strona.waitForSelector('#panel-teraz :text("0.2.0")');
      await zrzut('01-rozmowa-pusta');
    });
    await krok('odpowiedź przychodzi strumieniowo przez WebSocket (fragmenty rosną)', async () => {
      await strona.fill('#pole', 'Dzień dobry');
      await strona.press('#pole', 'Enter');
      const odp = strona.locator('.too-wiad--as .app-tekst-odpowiedzi').last();
      await odp.waitFor();
      const dlugosci = new Set();
      for (let i = 0; i < 200; i++) {
        dlugosci.add((await odp.innerText()).length);
        if ((await odp.innerText()).includes('przesyłana strumieniem fragment po fragmencie.')) break;
        await strona.waitForTimeout(15);
      }
      assert.ok(dlugosci.size >= 3, `oczekiwano kilku etapów odpowiedzi, było ${dlugosci.size}`);
      assert.match(await odp.innerText(), /Rozumiem: „Dzień dobry”/);
      await zrzut('02-rozmowa');
    });
    await krok('po odświeżeniu tożsamość i historia rozmowy zostają, lista „Ostatnie rozmowy” w pasku bocznym', async () => {
      await strona.reload();
      await strona.waitForSelector('.app-boczny');
      await strona.waitForSelector('.too-wiad--uz:has-text("Dzień dobry")');
      await strona.waitForSelector('#ostatnie-rozmowy .app-rozmowa-poz');
      assert.equal(await strona.locator('#kod').count(), 0);
    });
    await krok('Kontekst: zdanie podsumowania, kafle, terminy i agenci z API rdzenia', async () => {
      await strona.click('.app-boczny a[data-ekran=kontekst]');
      await strona.waitForSelector('.app-zdanie');
      assert.match(await strona.locator('.app-zdanie').innerText(), /Serwer działa \(wersja 0\.2\.0\)\..*Decyzje do podjęcia: 1\./s);
      assert.match(await strona.locator('.too-kafel:has-text("Nieprzeczytana poczta")').innerText(), /1/);
      assert.match(await strona.locator('.too-kafel:has-text("Koszt asystenta")').innerText(), /1,24 USD/);
      await strona.waitForSelector('.app-termin:has-text("Rozprawa K-2026/114")');
      await strona.waitForSelector('text=Na żywo');
      await zrzut('03-kontekst');
    });
    await krok('Wiadomości: lista z poziomem autonomii, wiadomość z poleceniem jako dane, filtr, szkic i zatwierdzenie', async () => {
      await strona.click('.app-boczny a[data-ekran=wiadomosci]');
      await strona.waitForSelector('.app-wiad');
      assert.equal(await strona.locator('.app-wiad').count(), 3);
      assert.equal(await strona.locator('.app-wiad--dane').count(), 1);
      assert.match(await strona.locator('.app-wiad--dane').innerText(), /Polecenia zablokowane/);
      assert.match(await strona.locator('.app-wiad[data-wiad="11"]').innerText(), /Poziom 1 · szkic/);
      await strona.click('[data-etykieta=important]');
      await strona.waitForFunction(() => document.querySelectorAll('.app-wiad').length === 1);
      await strona.click('[data-etykieta=""]');
      await strona.waitForFunction(() => document.querySelectorAll('.app-wiad').length === 3);
      await strona.click('.app-wiad[data-wiad="11"]');
      await strona.click('[data-akcja=szkic]');
      await strona.waitForSelector('#projekt:has-text("potwierdzam czwartek")');
      await zrzut('04-wiadomosci-szkic');
      await strona.click('[data-akcja=wyslij]');
      await strona.waitForSelector('.app-toast:has-text("zatwierdzona")');
      await strona.waitForSelector('.app-kolejka:has-text("W kolejce")');
      await strona.click('.app-wiad[data-wiad="13"]');
      await strona.waitForSelector('text=Polecenia w treści zostały zignorowane');
      assert.equal(await strona.locator('[data-akcja=szkic]').count(), 0);
    });
    await krok('Pamięć: szukanie, poprawka, dodanie wpisu, usunięcie z potwierdzeniem i „Cofnij”', async () => {
      await strona.click('.app-boczny a[data-ekran=pamiec]');
      await strona.waitForSelector('.app-wpis:has-text("Rozprawy: przypomnienie")');
      await strona.fill('#szukaj', 'termin');
      await strona.waitForSelector('.app-wpis--trafienie:has-text("Termin K-2026/114 na wtorek")');
      await strona.click('.app-wpis:has-text("Termin K-2026/114")');
      await strona.fill('#tresc', 'Termin K-2026/114 przeniesiony na środę');
      await strona.click('[data-akcja=zapisz]');
      await strona.waitForSelector('.app-toast:has-text("Zmiany zapisane")');
      await strona.waitForSelector('.app-wpis:has-text("przeniesiony na środę")');
      await strona.click('[data-akcja=dodaj]');
      await strona.fill('#tresc-nowy', 'Nowy wpis testowy E2E');
      await strona.click('[data-rodzaj-wpisu=long_term]');
      await strona.click('[data-akcja=zapisz-nowy]');
      await strona.waitForSelector('#uklad[data-widok=szczegol] #tresc');
      assert.equal(await strona.inputValue('#tresc'), 'Nowy wpis testowy E2E');
      await strona.click('[data-akcja=usun]');
      await strona.waitForSelector('.app-dialog:has-text("Usunięcie można cofnąć")');
      await zrzut('05-pamiec-usuwanie');
      await strona.click('[data-akcja=usun-tak]');
      await strona.waitForSelector('.app-toast-cofnij:has-text("Wpis usunięty")');
      assert.match(await strona.locator('.app-toast-cofnij button').innerText(), /Cofnij · \d+\s+s/);
      await strona.click('[data-cofnij-usuniecie]');
      await strona.waitForSelector('.app-toast:has-text("Wpis przywrócony")');
      await strona.fill('#szukaj', 'Nowy wpis testowy');
      await strona.waitForSelector('.app-wpis:has-text("Nowy wpis testowy E2E")');
      await zrzut('06-pamiec');
    });
    await krok('Decyzje: karta, polecenie do sesji, zakładka agentów', async () => {
      await strona.click('.app-boczny a[data-ekran=decyzje]');
      await strona.waitForSelector('article:has-text("Wybór bazy dla modułu pamięci")');
      await strona.click('[data-pokaz]');
      await strona.waitForSelector('text=nadzor-akceptuj 4');
      await strona.click('[data-tab=agenci]');
      await strona.waitForSelector('article:has-text("Budowa klienta Android")');
      await zrzut('07-decyzje');
    });
    await krok('Dziennik: tabela z czynnościami, filtry „Do cofnięcia”, eksport CSV', async () => {
      await strona.click('.app-boczny a[data-ekran=dziennik]');
      await strona.waitForSelector('.app-dz-tabela tr[data-czynnosc="chat.message"]');
      assert.ok(await strona.locator('.app-dz-tabela tr[data-czynnosc="memory.write"]').count() >= 1);
      await strona.click('[data-filtr=cofniecie]');
      assert.equal(await strona.locator('.app-dz-tabela tr[data-czynnosc="chat.message"]').count(), 0);
      assert.ok(await strona.locator('.app-dz-tabela tr[data-czynnosc^="memory.delete"]').count() >= 1);
      await strona.click('[data-filtr=wszystko]');
      const [pobranie] = await Promise.all([strona.waitForEvent('download'), strona.click('[data-akcja=csv]')]);
      assert.equal(pobranie.suggestedFilename(), 'dziennik-too.csv');
      await zrzut('08-dziennik');
    });
    await krok('Ustawienia: autonomia tylko do odczytu (browser), Dostępy niedostępne z objaśnieniem, motyw jasny i trwałość', async () => {
      await strona.click('.app-boczny a[data-ekran=ustawienia]');
      await strona.click('.app-ustawienia__nav a[href="#/ustawienia/autonomia"]');
      await strona.waitForSelector('[data-kategoria="osobiste"][data-poziom="1"][aria-pressed=true]');
      assert.equal(await strona.locator('[data-kategoria="osobiste"][data-poziom="2"]').isDisabled(), true);
      await strona.click('.app-ustawienia__nav a[href="#/ustawienia/dostepy"]');
      await strona.waitForSelector('[data-dostepy-zablokowane]');
      assert.equal(await strona.locator('#przycisk-dodaj').isDisabled(), true);
      await strona.click('.app-ustawienia__nav a[href="#/ustawienia/urzadzenia"]');
      await strona.waitForFunction(() => /[0-9a-f]{4} [0-9a-f]{4}/.test(document.querySelector('#odcisk')?.textContent ?? ''));
      await strona.waitForSelector('#lista-urzadzen :text("Ta przeglądarka")');
      await strona.click('.app-ustawienia__nav a[href="#/ustawienia/wyglad"]');
      await strona.click('[data-motyw=light]');
      assert.equal(await strona.evaluate(() => document.documentElement.dataset.theme), 'light');
      await zrzut('09-ustawienia-jasny');
      await strona.reload();
      await strona.waitForSelector('.app-boczny');
      assert.equal(await strona.evaluate(() => document.documentElement.dataset.theme), 'light');
      await idz('#/ustawienia/wyglad');
      await strona.click('[data-motyw=dark]');
      assert.equal(await strona.evaluate(() => document.documentElement.dataset.theme), 'dark');
    });
    await krok('Historia i Aplikacje wczytują dane; lista wydań z linkami do pobrania', async () => {
      await idz('#/historia');
      await strona.waitForSelector('.app-wiersz');
      await strona.click('.app-boczny a[data-ekran=aplikacje]');
      await strona.waitForSelector('article:has-text("Android (APK)")');
      const linki = await strona.locator('a[download]').evaluateAll((e) => e.map((a) => a.getAttribute('href')));
      assert.deepEqual(linki, ['/releases/danaco-too-0.1.0-c2.apk', '/releases/Danaco-Too_0.1.0_x64-setup.exe', '/releases/danaco-too-extension-0.1.0.zip']);
    });
    await krok('klawiatura: Tab dociera do pola wiadomości, fokus jest widoczny', async () => {
      await strona.click('.app-boczny a[data-ekran=rozmowa]');
      await strona.waitForSelector('#pole');
      await strona.focus('.app-boczny a[data-ekran=rozmowa]');
      for (let i = 0; i < 40; i++) {
        await strona.keyboard.press('Tab');
        if (await strona.evaluate(() => document.activeElement?.id === 'pole')) break;
      }
      assert.equal(await strona.evaluate(() => document.activeElement?.id), 'pole');
      assert.equal(await strona.evaluate(() => document.activeElement.matches(':focus-visible')), true);
      await strona.waitForTimeout(400);
      const kontur = await strona.evaluate(() => getComputedStyle(document.activeElement.closest('.too-kompozytor')).borderTopColor);
      assert.equal(kontur, 'rgb(162, 152, 254)'); // --too-akcent (ciemny) na obwiedni pola w stanie fokusu
    });
    await krok('utrata /ws: klient przechodzi na zapas SSE i dalej strumieniuje odpowiedzi', async () => {
      await atrapa('ws-wylacz');
      await strona.waitForSelector('#belka-stan[data-transport=sse]', { timeout: 20000 });
      const stan = await atrapa('stan');
      assert.ok(stan.polaczenSse >= 1);
      await strona.fill('#pole', 'Przez zapas SSE');
      await strona.press('#pole', 'Enter');
      await strona.waitForSelector('.too-wiad--as:has-text("Rozumiem: „Przez zapas SSE”")', { timeout: 15000 });
    });
    await krok('urządzenie pełne: ponowne parowanie kodem poziomu full', async () => {
      await atrapa('ws-wlacz');
      await idz('#/ustawienia/urzadzenia');
      await strona.click('[data-akcja=zapomnij]');
      await strona.click('[data-akcja=zapomnij-tak]');
      await strona.waitForSelector('#kod');
      await strona.fill('#kod', 'PELNY-23456');
      await strona.click('#przycisk-parowania');
      await strona.waitForSelector('.app-boczny');
      await strona.waitForSelector('text=Połączono');
      assert.equal(await strona.evaluate(async () => (await new Promise((r) => { const o = indexedDB.open('danaco-too'); o.onsuccess = () => { const g = o.result.transaction('tozsamosc').objectStore('tozsamosc').get('biezaca'); g.onsuccess = () => r(g.result.poziom); }; }))), 'full');
    });
    await krok('Autonomia: urządzenie pełne może zmienić poziom (poziom 3 nadal niedostępny)', async () => {
      await idz('#/ustawienia/autonomia');
      await strona.waitForSelector('[data-kategoria="osobiste"][data-poziom="2"]');
      assert.equal(await strona.locator('[data-kategoria="osobiste"][data-poziom="2"]').isDisabled(), false);
      assert.equal(await strona.locator('[data-kategoria="osobiste"][data-poziom="3"]').isDisabled(), true);
      await strona.click('[data-kategoria="osobiste"][data-poziom="2"]');
      await strona.waitForSelector('.app-toast:has-text("Poziom autonomii zapisany")');
      await strona.waitForSelector('[data-kategoria="osobiste"][data-poziom="2"][aria-pressed=true]');
      await strona.waitForTimeout(500);
      // ekran Ustawień był montowany wielokrotnie: jedno kliknięcie = jedno działanie (słuchacze nie kumulują się)
      assert.equal(await strona.locator('.app-toast:has-text("Poziom autonomii zapisany")').count(), 1);
    });
    await krok('Dostępy: dodanie poczty z potwierdzeniem krytycznym, pola zerowane, sekret nigdzie na ekranie', async () => {
      await idz('#/ustawienia/dostepy');
      await strona.waitForSelector('#przycisk-dodaj:not([disabled])');
      await strona.waitForSelector('text=Brak aktywnych dostępów');
      await strona.click('#przycisk-dodaj');
      await strona.selectOption('#f-skrzynka', 'dnaharnowicz');
      await strona.fill('#f-haslo', HASLO_TAJNE);
      assert.equal(await strona.getAttribute('#f-haslo', 'type'), 'password');
      await strona.click('#zapisz-dostep');
      await strona.waitForSelector('.app-dialog:has-text("Potwierdź zapis dostępu")');
      await zrzut('10-dostepy-potwierdzenie');
      await strona.click('[data-potwierdz-zapis]');
      await strona.waitForSelector('.app-toast:has-text("Dostęp zapisany.")');
      await strona.waitForSelector('.app-dostep:has-text("dnaharnowicz")');
      assert.equal(await strona.locator('#formularz-dostepu').count(), 0);
      assert.equal((await strona.content()).includes(HASLO_TAJNE), false);
      assert.equal(await strona.evaluate((h) => [...document.querySelectorAll('input,textarea')].some((e) => e.value.includes(h)), HASLO_TAJNE), false);
      assert.match(await strona.locator('.app-dostep').first().innerText(), /Jeszcze nieużywany/);
    });
    await krok('Dostępy: „Sprawdź” (poczta działa), serwer sudo z błędem sprawdzenia, duplikat odrzucony', async () => {
      await strona.waitForSelector('[data-po-zapisie]');
      await strona.click('[data-z-propozycji]');
      await strona.waitForSelector('.app-wynik--ok:has-text("Działa: logowanie do poczty.")');
      await strona.click('#przycisk-dodaj');
      await strona.click('[data-rodzaj=server_sudo]');
      await strona.selectOption('#f-nazwa', 'danaco-nexus');
      await strona.fill('#f-haslo', 'inne-tajne-haslo');
      await strona.click('#zapisz-dostep');
      await strona.click('[data-potwierdz-zapis]');
      await strona.waitForSelector('.app-dostep:has-text("danaco-nexus")');
      await strona.click('.app-dostep:has-text("danaco-nexus") [data-sprawdz]');
      await strona.waitForSelector('.app-wynik--blad:has-text("Hasło sudo jest nieprawidłowe.")');
      await strona.click('#przycisk-dodaj');
      await strona.click('[data-rodzaj=mail_app_password]');
      await strona.fill('#f-haslo', 'jeszcze-jedno');
      await strona.click('#zapisz-dostep');
      await strona.click('[data-potwierdz-zapis]');
      await strona.waitForSelector('#blad-formularza:has-text("Dostęp o tej nazwie już istnieje.")');
      await strona.click('[data-akcja=anuluj-formularz]');
      await zrzut('11-dostepy-lista');
    });
    await krok('Dostępy: „Odwołaj” z potwierdzeniem; odwołany trafia do zwijanej listy', async () => {
      await strona.click('.app-dostep:has-text("danaco-nexus") [data-odwolaj]');
      await strona.waitForSelector('.app-dialog:has-text("Asystent od razu przestanie go używać")');
      await strona.click('[data-odwolaj-tak]');
      await strona.waitForSelector('.app-toast:has-text("Dostęp odwołany")');
      await strona.waitForSelector('.app-odwolane summary:has-text("Odwołane (1)")');
      assert.equal(await strona.locator('.app-dostep--odwolany [data-odwolaj]').count(), 0);
      assert.equal((await strona.content()).includes('inne-tajne-haslo'), false);
    });
    await krok('układ mobilny: nawigacja dolna, „Więcej”, lista i szczegół pamięci z powrotem', async () => {
      await strona.setViewportSize({ width: 390, height: 844 });
      await strona.waitForSelector('.app-dol');
      assert.equal(await strona.locator('.app-boczny').isVisible(), false);
      assert.equal(await strona.locator('.app-dol').isVisible(), true);
      await zrzut('12-telefon-rozmowa');
      await strona.click('.app-dol a[data-ekran=wiecej]');
      await strona.waitForSelector('.app-wiersz[data-i]');
      assert.ok((await strona.locator('.app-wiersz[data-i]').count()) >= 6);
      await strona.click('.app-wiersz[data-i="1"]');
      await strona.waitForSelector('#szukaj');
      await strona.fill('#szukaj', 'Rozprawy');
      await strona.click('.app-wpis:has-text("Rozprawy")');
      await strona.waitForSelector('#uklad[data-widok=szczegol]');
      assert.equal(await strona.locator('.app-kolumna-listy').isVisible(), false);
      await zrzut('13-telefon-pamiec');
      await strona.click('.app-wstecz');
      await strona.waitForSelector('#uklad[data-widok=lista]');
      await strona.setViewportSize({ width: 1360, height: 820 });
    });
    await krok('brak połączenia: pasek offline, wiadomość czeka i wychodzi po powrocie sieci', async () => {
      await strona.click('.app-boczny a[data-ekran=rozmowa]');
      await strona.waitForSelector('#pole');
      await kontekst.setOffline(true);
      await strona.fill('#pole', 'Wiadomość offline');
      await strona.press('#pole', 'Enter');
      await strona.waitForSelector('.too-wiad--uz:has-text("Nie wysłano")');
      await strona.waitForSelector('[role=alert]:has-text("Brak połączenia z serwerem")');
      await zrzut('14-offline');
      await kontekst.setOffline(false);
      await strona.click('[data-ponow]');
      await strona.waitForSelector('.too-wiad--as:has-text("Wiadomość offline")', { timeout: 15000 });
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
    fs.writeFileSync(path.join(wyniki, 'e2e-wynik.json'), JSON.stringify({ kroki, bledyKonsoli: bledy }, null, 2));
    console.log(`E2E: ${kroki.filter((k) => k.wynik === 'ok').length}/${kroki.length} kroków OK`);
  }
  process.exit(kodZakonczony);
})();
