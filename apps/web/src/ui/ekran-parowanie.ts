// Ekran parowania: kod jednorazowy + klucz Ed25519 tej przeglądarki (niewyeksportowywalny).
import { BladRdzenia } from '../core/klient.ts';
import { esc, ikona } from './html.ts';
import type { Aplikacja } from './typy.ts';

function proponowanaNazwa(): string {
  const ua = navigator.userAgent;
  const przegladarka = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Przeglądarka';
  const system = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${przegladarka}${system ? ` · ${system}` : ''}`;
}

function blad(tytul: string, opis?: string): string {
  return `<div class="too-komunikat too-komunikat--blad" role="alert">${ikona('uwaga')}<div><div class="too-komunikat__tytul">${tytul}</div>${opis ? `<div class="too-komunikat__opis">${opis}</div>` : ''}</div></div>`;
}

export function montujParowanie(aplikacja: Aplikacja, korzen: HTMLElement, komunikat?: string): void {
  korzen.innerHTML = `
    <div class="app-parowanie__kolumna too-parowanie">
      ${komunikat ? blad(esc(komunikat)) : ''}
      <p class="too-nadtytul">Parowanie urządzenia</p>
      <h1 class="app-parowanie__tytul">Połącz tę przeglądarkę z <span class="too-zorza-tekst">Danaco&nbsp;Too</span></h1>
      <div class="too-karta app-parowanie__karta">
        <h3>Własny klucz podpisu tej przeglądarki</h3>
        <p>Przeglądarka tworzy własny klucz podpisu (Ed25519). Klucz prywatny zostaje w tej przeglądarce i nie może zostać z niej wyeksportowany. Rdzeń poznaje tylko klucz publiczny i kod jednorazowy.</p>
      </div>
      <form class="too-karta app-parowanie__karta app-formularz" id="formularz-parowania" novalidate>
        <div class="too-pole"><label for="kod">Kod parowania (10 znaków)</label>
          <input class="app-pole-kod" id="kod" name="kod" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="np. K7M2-QX9PD4" aria-describedby="kod-opis" required>
          <span class="too-pole__komunikat" id="kod-opis">Kod jest ważny 10 minut i działa raz. Wielkość liter i myślniki nie mają znaczenia.</span></div>
        <div class="too-pole"><label for="nazwa">Nazwa urządzenia</label>
          <input id="nazwa" name="nazwa" autocomplete="off" maxlength="60" value="${esc(proponowanaNazwa())}" required></div>
        <div id="blad-parowania" role="alert" aria-live="assertive"></div>
        <div><button class="too-btn too-btn--glowny too-btn--duzy" type="submit" id="przycisk-parowania">Sparuj urządzenie</button></div>
      </form>
      <div class="too-karta app-parowanie__karta">
        <h3>${ikona('tarcza', true)} Skąd wziąć kod i kto go zatwierdza</h3>
        <p><b>Danaco Official zatwierdza parowanie, wystawiając kod</b> — na serwerze rdzenia poleceniem <code class="too-mono">python -m danaco_too.admin pair</code> albo na już sparowanym telefonie lub komputerze (Ustawienia → Urządzenia → Dodaj urządzenie). Kod przepisujesz tutaj; po jego użyciu rdzeń zapisuje klucz publiczny tej przeglądarki.</p>
        <p>Przeglądarka otrzymuje poziom <b>browser</b>: rozmowa, pamięć, kontekst, wiadomości i decyzje w trybie podglądu, bez działań krytycznych i bez sejfu dostępów. Odwołać urządzenie może Danaco Official poleceniem <code class="too-mono">admin revoke</code>.</p>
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
        : blad(esc(e instanceof Error ? e.message : 'Nie udało się sparować urządzenia.'));
      kod.focus();
    }
  });
  kod.focus();
}
