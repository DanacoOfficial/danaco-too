// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Podmiana ekranu parowania klienta webowego (apps/web/src/ui/screen-pairing.ts) w aplikacji Windows: ten sam układ,
// komponenty too-* i teksty TEKST.parowanie (contracts/schemas/text-pl.json). Własne są tylko treści o komputerze:
// klucz w Menedżerze poświadczeń Windows zamiast WebCrypto i pełny zakres urządzenia (poziom „full”).
// Ekran jest zarazem kreatorem pierwszego uruchomienia: opcjonalny autostart i przybornik krawędzi (TEKST.funkcjeUrzadzen).
import { opisBledu, type OpisBledu } from '../../../web/src/text/errors.ts';
import { TEKST } from '../../../web/src/text/pl.ts';
import { esc, ikona } from '../../../web/src/ui/html.ts';
import { blokSzczegolow } from '../../../web/src/ui/text-html.ts';
import type { Aplikacja } from '../../../web/src/ui/types.ts';
import { czystyKodParowania, dlugosc, kodParowania, podlaczWalidacje, wymagane } from '../../../web/src/ui/validation.ts';
import { invoke } from '@tauri-apps/api/core';
import { dziennik } from './native.ts';

const PU = TEKST.funkcjeUrzadzen.pierwszeUruchomienie;
const H = TEKST.funkcjeUrzadzen.hello;

/** Wybory kreatora stosowane po udanym parowaniu (autostart: wpis HKCU\…\Run; przybornik: ustawienia aplikacji). */
async function zastosujPierwszeUruchomienie(autostart: boolean, przybornik: boolean): Promise<void> {
  try {
    await invoke('autostart_ustaw', { wlaczony: autostart });
    await invoke('przybornik_ustaw', { wlaczony: przybornik });
    dziennik(`pierwsze uruchomienie: autostart ${autostart}, przybornik ${przybornik}`);
  } catch (e) {
    dziennik(`pierwsze uruchomienie: błąd ${String(e).slice(0, 160)}`);
  }
}

// Moduł zastępuje oryginał dla importów z apps/web/src, więc eksportuje wszystko, czego tam się z niego używa.
export { BladObslugi, trybPoczatkowy, type TrybParowania } from '../../../web/src/ui/screen-pairing.ts';

/** Treści, którymi komputer różni się od przeglądarki; reszta ekranu pochodzi z TEKST.parowanie. */
export const TEKST_KOMPUTERA = {
  tytul: 'Połącz ten komputer z',
  nazwaDomyslna: 'Danaco Too · Windows',
  nazwaOpis: 'Pod tą nazwą komputer pojawi się na liście urządzeń.',
  bezpieczenstwoOpis: 'Ten komputer otrzyma własny klucz zabezpieczeń zapisany w Menedżerze poświadczeń Windows. Klucz zostaje na tym urządzeniu i nie trafia na serwer.',
  bezpieczenstwoSzczegoly: 'Klucz podpisu Ed25519 w Menedżerze poświadczeń Windows tego konta (poświadczenie „Danaco Too/urzadzenie”). Serwer zapisuje tylko klucz publiczny, po sprawdzeniu jednorazowego kodu parowania.',
  zakresOpis: 'Na komputerze dostępne są rozmowa, pamięć, kontekst, wiadomości, decyzje, autonomia i zarządzanie dostępami.',
} as const;

function blad(b: Partial<OpisBledu> & { tytul: string }): string {
  return `<div class="too-komunikat too-komunikat--blad" role="alert">${ikona('uwaga')}<div><div class="too-komunikat__tytul">${esc(b.tytul)}</div>${b.opis ? `<div class="too-komunikat__opis">${esc(b.opis)}</div>` : ''}${blokSzczegolow(b.szczegoly)}</div></div>`;
}

export function montujParowanie(aplikacja: Aplikacja, korzen: HTMLElement, komunikat?: string): void {
  const p = TEKST.parowanie;
  const k = TEKST_KOMPUTERA;
  korzen.innerHTML = `
    <div class="app-parowanie__kolumna too-parowanie">
      ${komunikat ? blad({ tytul: komunikat }) : ''}
      <p class="too-nadtytul">${esc(p.nadtytul)}</p>
      <h1 class="app-parowanie__tytul">${esc(k.tytul)} <span class="too-zorza-tekst">Danaco&nbsp;Too</span></h1>
      <div class="too-karta app-parowanie__karta">
        <h3>${esc(p.bezpieczenstwoTytul)}</h3>
        <p>${esc(k.bezpieczenstwoOpis)}</p>
        ${blokSzczegolow(k.bezpieczenstwoSzczegoly)}
      </div>
      <form class="too-karta app-parowanie__karta app-formularz" id="formularz-parowania" novalidate>
        <div class="too-pole"><label for="kod">${esc(p.kodEtykieta)}</label>
          <input class="app-pole-kod" id="kod" name="kod" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="${esc(p.kodPodpowiedz)}" aria-describedby="kod-opis" required data-testid="kod-parowania">
          <span class="too-pole__komunikat" id="kod-opis">${esc(p.kodOpis)}</span></div>
        <div class="too-pole"><label for="nazwa">${esc(p.nazwaEtykieta)}</label>
          <input id="nazwa" name="nazwa" autocomplete="off" maxlength="60" value="${esc(k.nazwaDomyslna)}" aria-describedby="nazwa-opis" required>
          <span class="too-pole__komunikat" id="nazwa-opis">${esc(k.nazwaOpis)}</span></div>
        <fieldset class="app-pierwsze" id="pierwsze-uruchomienie" data-testid="pierwsze-uruchomienie">
          <legend>${esc(PU.tytul)}</legend>
          <label class="app-pierwsze__wybor"><input type="checkbox" id="pierwsze-autostart" data-testid="pierwsze-autostart">
            <span>${esc(PU.autostart)}<span class="app-pierwsze__opis">${esc(PU.autostartOpis)}</span></span></label>
          <label class="app-pierwsze__wybor"><input type="checkbox" id="pierwsze-przybornik" data-testid="pierwsze-przybornik">
            <span>${esc(PU.przybornik)}<span class="app-pierwsze__opis">${esc(PU.przybornikOpis.replace('{skrot}', 'Ctrl+Alt+P'))}</span></span></label>
        </fieldset>
        <div id="blad-parowania" role="alert" aria-live="assertive"></div>
        <div><button class="too-btn too-btn--glowny too-btn--duzy" type="submit" id="przycisk-parowania" data-testid="przycisk-parowania">${esc(p.przycisk)}</button></div>
      </form>
      <div class="too-karta app-parowanie__karta">
        <h3>${ikona('tarcza', true)} ${esc(p.kodSkadTytul)}</h3>
        <p>${esc(p.kodSkadOpis)}</p>
        <p>${esc(k.zakresOpis)}</p>
        ${blokSzczegolow(p.kodSkadSzczegoly)}
      </div>
    </div>`;
  const formularz = korzen.querySelector<HTMLFormElement>('#formularz-parowania')!;
  const kod = korzen.querySelector<HTMLInputElement>('#kod')!;
  const nazwa = korzen.querySelector<HTMLInputElement>('#nazwa')!;
  const komunikatBledu = korzen.querySelector<HTMLElement>('#blad-parowania')!;
  const przycisk = korzen.querySelector<HTMLButtonElement>('#przycisk-parowania')!;
  const autostart = korzen.querySelector<HTMLInputElement>('#pierwsze-autostart')!;
  const przybornik = korzen.querySelector<HTMLInputElement>('#pierwsze-przybornik')!;
  // stan bieżący (ponowne parowanie nie wyłącza tego, co już włączono)
  void invoke<boolean>('autostart_stan').then((w) => { autostart.checked = w; }).catch(() => undefined);
  void invoke<{ wlaczony: boolean }>('przybornik_stan').then((s) => { przybornik.checked = s.wlaczony; }).catch(() => undefined);
  const walidator = podlaczWalidacje(formularz, { kod: [wymagane, kodParowania], nazwa: [wymagane, dlugosc(2, 60)] });
  kod.addEventListener('input', () => {
    const pozycja = kod.selectionStart ?? kod.value.length;
    kod.value = kod.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    kod.setSelectionRange(pozycja, pozycja);
  });
  formularz.addEventListener('submit', async (zdarzenie) => {
    zdarzenie.preventDefault();
    komunikatBledu.innerHTML = '';
    if (!walidator.sprawdzWszystko()) return; // komunikaty pod polami (TEKST.walidacja), ognisko na pierwszym błędnym polu
    const czystyKod = czystyKodParowania(kod.value);
    przycisk.classList.add('too-btn--laduje');
    przycisk.disabled = true;
    const wybory = { autostart: autostart.checked, przybornik: przybornik.checked };
    try {
      await aplikacja.sparuj(czystyKod, nazwa.value.trim());
      await zastosujPierwszeUruchomienie(wybory.autostart, wybory.przybornik);
    } catch (e) {
      przycisk.classList.remove('too-btn--laduje');
      przycisk.disabled = false;
      // odmowa w Windows Hello albo w oknie potwierdzenia — komunikat warstwy natywnej zamiast ogólnego błędu parowania
      komunikatBledu.innerHTML = String(e).includes(H.odmowa) ? blad({ tytul: H.odmowa, opis: H.odmowaOpis }) : blad(opisBledu(e, p.bladOgolny));
      kod.focus();
    }
  });
  kod.focus();
}
