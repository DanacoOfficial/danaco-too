// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Ekran parowania: kod jednorazowy + klucz Ed25519 tej przeglądarki (niewyeksportowywalny). Teksty: TEKST.parowanie.
// Dwa tryby z tym samym formularzem: „Pierwsze urządzenie” (kod rejestracji wydany na serwerze przez Danaco Official,
// `python -m danaco_too.admin pair`) i „Kolejne urządzenie” (kod parowania z już sparowanego telefonu lub komputera).
// Rdzeń przyjmuje oba kody tą samą trasą rejestracji; tryby różnią się wyłącznie objaśnieniem, skąd wziąć kod.
import { opisBleduParowania, type OpisBledu } from '../text/errors.ts';
import { TEKST } from '../text/pl.ts';
import { esc, ikona } from './html.ts';
import { blokSzczegolow } from './text-html.ts';
import type { Aplikacja } from './types.ts';
import { czystyKodParowania, dlugosc, kodParowania, podlaczWalidacje, wymagane } from './validation.ts';

function proponowanaNazwa(): string {
  const ua = navigator.userAgent;
  const przegladarka = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : TEKST.parowanie.nazwaDomyslna;
  const system = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${przegladarka}${system ? ` · ${system}` : ''}`;
}

/** Przeglądarka bez podpisów Ed25519 w WebCrypto — zgłaszane przez `Aplikacja.sparuj`. */
export class BladObslugi extends Error {
  constructor() {
    super(TEKST.parowanie.brakObslugi.szczegoly);
    this.name = 'BladObslugi';
  }
}

function blad(b: Partial<OpisBledu> & { tytul: string }): string {
  return `<div class="too-komunikat too-komunikat--blad" role="alert">${ikona('uwaga')}<div><div class="too-komunikat__tytul">${esc(b.tytul)}</div>${b.opis ? `<div class="too-komunikat__opis">${esc(b.opis)}</div>` : ''}${blokSzczegolow(b.szczegoly)}</div></div>`;
}

export type TrybParowania = 'pierwsze' | 'kolejne';

/** Tryb początkowy: ponowne parowanie (jest komunikat o odłączeniu) — „Kolejne urządzenie”, w pozostałych przypadkach „Pierwsze urządzenie”. */
export function trybPoczatkowy(komunikat: string | undefined, hash: string): TrybParowania {
  if (/^#\/?pierwsze-urzadzenie$/.test(hash)) return 'pierwsze';
  if (/^#\/?kolejne-urzadzenie$/.test(hash)) return 'kolejne';
  return komunikat ? 'kolejne' : 'pierwsze';
}

export function montujParowanie(aplikacja: Aplikacja, korzen: HTMLElement, komunikat?: string, tryb: TrybParowania = trybPoczatkowy(komunikat, location.hash)): void {
  const p = TEKST.parowanie;
  const pierwsze = tryb === 'pierwsze';
  const zakladka = (t: TrybParowania, nazwa: string): string =>
    `<button type="button" data-tryb="${t}" aria-pressed="${t === tryb}">${esc(nazwa)}</button>`;
  const jakUzyskac = pierwsze
    ? `<ol class="app-parowanie__kroki">${p.pierwszeKroki.map((k) => `<li>${esc(k)}</li>`).join('')}</ol>${blokSzczegolow(p.pierwszeSzczegoly)}`
    : `<p>${esc(p.kodSkadOpis)}</p><p>${esc(p.zakresOpis)}</p>${blokSzczegolow(p.kodSkadSzczegoly)}`;
  korzen.innerHTML = `
    <div class="app-parowanie__kolumna too-parowanie">
      ${komunikat ? blad({ tytul: komunikat }) : ''}
      <div class="too-zakladki app-parowanie__tryby" role="group" aria-label="${esc(p.trybyAria)}">${zakladka('pierwsze', p.trybPierwsze)}${zakladka('kolejne', p.trybKolejne)}</div>
      <p class="too-nadtytul">${esc(pierwsze ? p.pierwszeNadtytul : p.nadtytul)}</p>
      <h1 class="app-parowanie__tytul">${esc(pierwsze ? p.pierwszeTytul : p.tytul)} <span class="too-zorza-tekst">Danaco&nbsp;Too</span></h1>
      <p class="app-parowanie__wstep">${esc(pierwsze ? p.pierwszeWstep : p.kolejneWstep)}</p>
      <div class="too-karta app-parowanie__karta">
        <h3>${esc(p.bezpieczenstwoTytul)}</h3>
        <p>${esc(p.bezpieczenstwoOpis)}</p>
        ${blokSzczegolow(p.bezpieczenstwoSzczegoly)}
      </div>
      <form class="too-karta app-parowanie__karta app-formularz" id="formularz-parowania" novalidate>
        <div class="too-pole"><label for="kod">${esc(pierwsze ? p.pierwszeKodEtykieta : p.kodEtykieta)}</label>
          <input class="app-pole-kod" id="kod" name="kod" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="${esc(p.kodPodpowiedz)}" aria-describedby="kod-opis" required>
          <span class="too-pole__komunikat" id="kod-opis">${esc(p.kodOpis)}</span></div>
        <div class="too-pole"><label for="nazwa">${esc(p.nazwaEtykieta)}</label>
          <input id="nazwa" name="nazwa" autocomplete="off" maxlength="60" value="${esc(proponowanaNazwa())}" aria-describedby="nazwa-opis" required>
          <span class="too-pole__komunikat" id="nazwa-opis">${esc(p.nazwaOpis)}</span></div>
        <div id="blad-parowania" role="alert" aria-live="assertive"></div>
        <div><button class="too-btn too-btn--glowny too-btn--duzy" type="submit" id="przycisk-parowania">${esc(pierwsze ? p.pierwszePrzycisk : p.przycisk)}</button></div>
      </form>
      <div class="too-karta app-parowanie__karta">
        <h3>${ikona('tarcza', true)} ${esc(p.kodSkadTytul)}</h3>
        ${jakUzyskac}
      </div>
    </div>`;
  const formularz = korzen.querySelector<HTMLFormElement>('#formularz-parowania')!;
  const kod = korzen.querySelector<HTMLInputElement>('#kod')!;
  const nazwa = korzen.querySelector<HTMLInputElement>('#nazwa')!;
  const komunikatBledu = korzen.querySelector<HTMLElement>('#blad-parowania')!;
  const przycisk = korzen.querySelector<HTMLButtonElement>('#przycisk-parowania')!;
  for (const zakladkaTrybu of korzen.querySelectorAll<HTMLButtonElement>('[data-tryb]')) {
    zakladkaTrybu.addEventListener('click', () => {
      const nowy = zakladkaTrybu.dataset.tryb as TrybParowania;
      if (nowy === tryb) return;
      montujParowanie(aplikacja, korzen, undefined, nowy);
      korzen.querySelector<HTMLButtonElement>(`[data-tryb="${nowy}"]`)?.focus();
    });
  }
  const walidator = podlaczWalidacje(formularz, { kod: [wymagane, kodParowania], nazwa: [wymagane, dlugosc(2, 60)] });
  kod.addEventListener('input', () => {
    const pozycja = kod.selectionStart ?? kod.value.length;
    kod.value = kod.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    kod.setSelectionRange(pozycja, pozycja);
  });
  formularz.addEventListener('submit', async (zdarzenie) => {
    zdarzenie.preventDefault();
    komunikatBledu.innerHTML = '';
    if (!walidator.sprawdzWszystko()) return; // komunikaty pod polami, ognisko na pierwszym błędnym polu
    const czystyKod = czystyKodParowania(kod.value);
    przycisk.classList.add('too-btn--laduje');
    przycisk.disabled = true;
    try {
      await aplikacja.sparuj(czystyKod, nazwa.value.trim());
    } catch (e) {
      przycisk.classList.remove('too-btn--laduje');
      przycisk.disabled = false;
      komunikatBledu.innerHTML = blad(e instanceof BladObslugi ? p.brakObslugi : opisBleduParowania(e, p.bladOgolny));
      kod.focus();
    }
  });
  kod.focus();
}
