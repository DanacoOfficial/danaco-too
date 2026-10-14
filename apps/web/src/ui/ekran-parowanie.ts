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

export function montujParowanie(aplikacja: Aplikacja, korzen: HTMLElement, komunikat?: string): void {
  korzen.innerHTML = `
    <div class="too-nag"><h2>Parowanie urządzenia</h2></div>
    <div class="too-tresc too-parowanie">
      ${komunikat ? `<div class="too-blad" role="alert">${ikona('uwaga')}<div>${esc(komunikat)}</div></div>` : ''}
      <h1 class="too-hero">Połącz tę przeglądarkę z Danaco&nbsp;Too.</h1>
      <div class="too-karta">
        <h3>Własny klucz podpisu tej przeglądarki</h3>
        <p>Przeglądarka tworzy własny klucz podpisu (Ed25519). Klucz prywatny zostaje w tej przeglądarce i nie może zostać z niej wyeksportowany. Rdzeń poznaje tylko klucz publiczny i kod jednorazowy.</p>
      </div>
      <form class="too-karta" id="formularz-parowania" novalidate>
        <label class="too-etyk" for="kod">Kod parowania (10 znaków)</label>
        <input class="too-pole too-pole--kod" id="kod" name="kod" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="np. K7M2-QX9PD4" aria-describedby="kod-opis" required>
        <small id="kod-opis">Kod jest ważny 10 minut i działa raz. Wielkość liter i myślniki nie mają znaczenia.</small>
        <label class="too-etyk" for="nazwa">Nazwa urządzenia</label>
        <input class="too-pole" id="nazwa" name="nazwa" autocomplete="off" maxlength="60" value="${esc(proponowanaNazwa())}" required>
        <div id="blad-parowania" role="alert" aria-live="assertive"></div>
        <div class="too-rzad"><button class="too-btn too-btn--glowny" type="submit" id="przycisk-parowania">Sparuj urządzenie</button></div>
      </form>
      <div class="too-karta">
        <h3>${ikona('tarcza', true)} Skąd wziąć kod i kto go zatwierdza</h3>
        <p><b>Danaco Official zatwierdza parowanie, wystawiając kod</b> — na serwerze rdzenia poleceniem <code class="too-mono">python -m danaco_too.admin pair</code> albo na już sparowanym telefonie lub komputerze (Ustawienia → Urządzenia → Dodaj urządzenie). Kod przepisujesz tutaj; po jego użyciu rdzeń zapisuje klucz publiczny tej przeglądarki.</p>
        <p>Przeglądarka otrzymuje poziom <b>browser</b>: rozmowa, historia, decyzje i agenci w trybie podglądu, bez działań krytycznych. Odwołać urządzenie może Danaco Official poleceniem <code class="too-mono">admin revoke</code>.</p>
      </div>
    </div>`;
  const formularz = korzen.querySelector<HTMLFormElement>('#formularz-parowania')!;
  const kod = korzen.querySelector<HTMLInputElement>('#kod')!;
  const nazwa = korzen.querySelector<HTMLInputElement>('#nazwa')!;
  const blad = korzen.querySelector<HTMLElement>('#blad-parowania')!;
  const przycisk = korzen.querySelector<HTMLButtonElement>('#przycisk-parowania')!;
  kod.addEventListener('input', () => {
    const pozycja = kod.selectionStart ?? kod.value.length;
    kod.value = kod.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    kod.setSelectionRange(pozycja, pozycja);
  });
  formularz.addEventListener('submit', async (zdarzenie) => {
    zdarzenie.preventDefault();
    blad.innerHTML = '';
    const czystyKod = kod.value.replace(/[\s-]/g, '').toUpperCase();
    if (czystyKod.length !== 10) {
      blad.innerHTML = `<div class="too-blad">${ikona('uwaga')}<div>Kod musi mieć 10 znaków.<br><span>Sprawdź kod otrzymany od Danaco Official.</span></div></div>`;
      kod.focus();
      return;
    }
    if (!nazwa.value.trim()) {
      blad.innerHTML = `<div class="too-blad">${ikona('uwaga')}<div>Podaj nazwę urządzenia.</div></div>`;
      nazwa.focus();
      return;
    }
    przycisk.classList.add('is-load');
    przycisk.disabled = true;
    try {
      await aplikacja.sparuj(czystyKod, nazwa.value.trim());
    } catch (e) {
      przycisk.classList.remove('is-load');
      przycisk.disabled = false;
      const opis = e instanceof BladRdzenia
        ? e.offline ? 'Brak połączenia z rdzeniem.<br><span>Sprawdź sieć i spróbuj ponownie.</span>' : `${esc(e.message)}<br><span>Kod błędu: ${esc(e.kod)}</span>`
        : esc(e instanceof Error ? e.message : 'Nie udało się sparować urządzenia.');
      blad.innerHTML = `<div class="too-blad">${ikona('uwaga')}<div>${opis}</div></div>`;
      kod.focus();
    }
  });
  kod.focus();
}
