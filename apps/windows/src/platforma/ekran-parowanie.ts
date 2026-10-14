// Podmiana ekranu parowania klienta webowego (apps/web/src/ui/ekran-parowanie.ts) w aplikacji Windows: ten sam układ
// i komponenty too-*, treść dla komputera — klucz w Menedżerze poświadczeń Windows, poziom „full”.
import { BladRdzenia } from '../../../web/src/core/klient.ts';
import { esc, ikona } from '../../../web/src/ui/html.ts';
import type { Aplikacja } from '../../../web/src/ui/typy.ts';

function proponowanaNazwa(): string {
  return 'Danaco Too · Windows';
}

function blad(tytul: string, opis?: string): string {
  return `<div class="too-komunikat too-komunikat--blad" role="alert">${ikona('uwaga')}<div><div class="too-komunikat__tytul">${tytul}</div>${opis ? `<div class="too-komunikat__opis">${opis}</div>` : ''}</div></div>`;
}

export function montujParowanie(aplikacja: Aplikacja, korzen: HTMLElement, komunikat?: string): void {
  korzen.innerHTML = `
    <div class="app-parowanie__kolumna too-parowanie">
      ${komunikat ? blad(esc(komunikat)) : ''}
      <p class="too-nadtytul">Logowanie urządzenia</p>
      <h1 class="app-parowanie__tytul">Połącz ten komputer z <span class="too-zorza-tekst">Danaco&nbsp;Too</span></h1>
      <form class="too-karta app-parowanie__karta app-formularz" id="formularz-parowania" novalidate>
        <div class="too-pole"><label for="kod">Kod parowania (10 znaków)</label>
          <input class="app-pole-kod" id="kod" name="kod" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="np. K7M2-QX9PD4" aria-describedby="kod-opis" required data-testid="kod-parowania">
          <span class="too-pole__komunikat" id="kod-opis">Kod jest ważny 10 minut i działa raz. Wielkość liter i myślniki nie mają znaczenia.</span></div>
        <div class="too-pole"><label for="nazwa">Nazwa urządzenia</label>
          <input id="nazwa" name="nazwa" autocomplete="off" maxlength="60" value="${esc(proponowanaNazwa())}" required></div>
        <div id="blad-parowania" role="alert" aria-live="assertive"></div>
        <div><button class="too-btn too-btn--glowny too-btn--duzy" type="submit" id="przycisk-parowania" data-testid="przycisk-parowania">Zaloguj komputer</button></div>
      </form>
      <div class="too-karta app-parowanie__karta">
        <h3>${ikona('tarcza', true)} Klucz w Menedżerze poświadczeń Windows</h3>
        <p>Aplikacja tworzy własny klucz podpisu (Ed25519) i zapisuje go w Menedżerze poświadczeń Windows tego konta (poświadczenie „Danaco Too/urzadzenie”). Klucz nie trafia do interfejsu ani na serwer — rdzeń poznaje tylko klucz publiczny i kod jednorazowy, a każde żądanie jest podpisane.</p>
      </div>
      <div class="too-karta app-parowanie__karta">
        <h3>${ikona('info', true)} Skąd wziąć kod</h3>
        <p><b>Kod wystawia Danaco Official</b> — na serwerze rdzenia poleceniem <code class="too-mono">python -m danaco_too.admin pair</code> albo na już sparowanym urządzeniu (Ustawienia → Urządzenia → Dodaj urządzenie). Komputer otrzymuje poziom <b>full</b>: rozmowa, pamięć, kontekst, wiadomości, decyzje, autonomia i sejf dostępów. Odwołać urządzenie można poleceniem <code class="too-mono">admin revoke</code>.</p>
      </div>
    </div>`;
  const formularz = korzen.querySelector<HTMLFormElement>('#formularz-parowania')!;
  const kod = korzen.querySelector<HTMLInputElement>('#kod')!;
  const nazwa = korzen.querySelector<HTMLInputElement>('#nazwa')!;
  const komunikatBledu = korzen.querySelector<HTMLElement>('#blad-parowania')!;
  const przycisk = korzen.querySelector<HTMLButtonElement>('#przycisk-parowania')!;
  kod.addEventListener('input', () => {
    const pozycja = kod.selectionStart ?? kod.value.length;
    kod.value = kod.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    kod.setSelectionRange(pozycja, pozycja);
  });
  formularz.addEventListener('submit', async (zdarzenie) => {
    zdarzenie.preventDefault();
    komunikatBledu.innerHTML = '';
    const czystyKod = kod.value.replace(/[\s-]/g, '').toUpperCase();
    if (czystyKod.length !== 10) {
      komunikatBledu.innerHTML = blad('Kod musi mieć 10 znaków.', 'Sprawdź kod otrzymany od Danaco Official.');
      kod.focus();
      return;
    }
    if (!nazwa.value.trim()) {
      komunikatBledu.innerHTML = blad('Podaj nazwę urządzenia.');
      nazwa.focus();
      return;
    }
    przycisk.classList.add('too-btn--laduje');
    przycisk.disabled = true;
    try {
      await aplikacja.sparuj(czystyKod, nazwa.value.trim());
    } catch (e) {
      przycisk.classList.remove('too-btn--laduje');
      przycisk.disabled = false;
      komunikatBledu.innerHTML = e instanceof BladRdzenia
        ? e.offline ? blad('Brak połączenia z rdzeniem.', 'Sprawdź sieć i spróbuj ponownie.') : blad(esc(e.message), `Kod błędu: ${esc(e.kod)}`)
        : blad(esc(e instanceof Error ? e.message : typeof e === 'string' ? e : 'Nie udało się zalogować komputera.'));
      kod.focus();
    }
  });
  kod.focus();
}
