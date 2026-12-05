// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Ekran parowania: kod jednorazowy + klucz Ed25519 tej przeglądarki (niewyeksportowywalny). Teksty: TEKST.parowanie.
// Dwa tryby z tym samym formularzem: „Pierwsze urządzenie” (kod rejestracji wydany na serwerze przez Danaco Official,
// `python -m danaco_too.admin pair`) i „Kolejne urządzenie” (kod parowania z już sparowanego telefonu lub komputera).
// Rdzeń przyjmuje oba kody tą samą trasą rejestracji; tryby różnią się wyłącznie objaśnieniem, skąd wziąć kod.
import { pairingErrorDescription, type ErrorDescription } from '../text/errors.ts';
import { TEXT } from '../text/pl.ts';
import { esc, icon } from './html.ts';
import { detailsBlock } from './text-html.ts';
import type { App } from './types.ts';
import { cleanPairingCode, length, pairingCode, attachValidation, required } from './validation.ts';

function suggestedName(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : TEXT.pairing.defaultName;
  const system = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${browser}${system ? ` · ${system}` : ''}`;
}

/** Przeglądarka bez podpisów Ed25519 w WebCrypto — zgłaszane przez `Aplikacja.sparuj`. */
export class ErrorHandlers extends Error {
  constructor() {
    super(TEXT.pairing.noSupport.details);
    this.name = 'BladObslugi';
  }
}

function error(b: Partial<ErrorDescription> & { title: string }): string {
  return `<div class="too-komunikat too-komunikat--blad" role="alert">${icon('uwaga')}<div><div class="too-komunikat__tytul">${esc(b.title)}</div>${b.description ? `<div class="too-komunikat__opis">${esc(b.description)}</div>` : ''}${detailsBlock(b.details)}</div></div>`;
}

export type PairingMode = 'pierwsze' | 'kolejne';

/** Tryb początkowy: ponowne parowanie (jest komunikat o odłączeniu) — „Kolejne urządzenie”, w pozostałych przypadkach „Pierwsze urządzenie”. */
export function initialMode(message: string | undefined, hash: string): PairingMode {
  if (/^#\/?pierwsze-urzadzenie$/.test(hash)) return 'pierwsze';
  if (/^#\/?kolejne-urzadzenie$/.test(hash)) return 'kolejne';
  return message ? 'kolejne' : 'pierwsze';
}

export function mountPairing(app: App, root: HTMLElement, message?: string, mode: PairingMode = initialMode(message, location.hash)): void {
  const p = TEXT.pairing;
  const first = mode === 'pierwsze';
  const tab = (t: PairingMode, name: string): string =>
    `<button type="button" data-tryb="${t}" aria-pressed="${t === mode}">${esc(name)}</button>`;
  const howToObtain = first
    ? `<ol class="app-parowanie__kroki">${p.firstSteps.map((k) => `<li>${esc(k)}</li>`).join('')}</ol>${detailsBlock(p.firstDetails)}`
    : `<p>${esc(p.codeSourceDescription)}</p><p>${esc(p.scopeDescription)}</p>${detailsBlock(p.codeSourceDetails)}`;
  root.innerHTML = `
    <div class="app-parowanie__kolumna too-parowanie">
      ${message ? error({ title: message }) : ''}
      <div class="too-zakladki app-parowanie__tryby" role="group" aria-label="${esc(p.modesAria)}">${tab('pierwsze', p.modeFirst)}${tab('kolejne', p.modeNext)}</div>
      <p class="too-nadtytul">${esc(first ? p.firstOverline : p.kicker)}</p>
      <h1 class="app-parowanie__tytul">${esc(first ? p.firstTitle : p.title)} <span class="too-zorza-tekst">Danaco&nbsp;Too</span></h1>
      <p class="app-parowanie__wstep">${esc(first ? p.firstIntro : p.nextIntro)}</p>
      <div class="too-karta app-parowanie__karta">
        <h3>${esc(p.securityTitle)}</h3>
        <p>${esc(p.securityDescription)}</p>
        ${detailsBlock(p.securityDetails)}
      </div>
      <form class="too-karta app-parowanie__karta app-formularz" id="formularz-parowania" novalidate>
        <div class="too-pole"><label for="kod">${esc(first ? p.firstCodeLabel : p.codeLabel)}</label>
          <input class="app-pole-kod" id="kod" name="kod" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="${esc(p.codeHint)}" aria-describedby="kod-opis" required>
          <span class="too-pole__komunikat" id="kod-opis">${esc(p.codeDescription)}</span></div>
        <div class="too-pole"><label for="nazwa">${esc(p.nameLabel)}</label>
          <input id="nazwa" name="nazwa" autocomplete="off" maxlength="60" value="${esc(suggestedName())}" aria-describedby="nazwa-opis" required>
          <span class="too-pole__komunikat" id="nazwa-opis">${esc(p.nameDescription)}</span></div>
        <div id="blad-parowania" role="alert" aria-live="assertive"></div>
        <div><button class="too-btn too-btn--glowny too-btn--duzy" type="submit" id="przycisk-parowania">${esc(first ? p.firstButton : p.button)}</button></div>
      </form>
      <div class="too-karta app-parowanie__karta">
        <h3>${icon('tarcza', true)} ${esc(p.codeSourceTitle)}</h3>
        ${howToObtain}
      </div>
    </div>`;
  const form = root.querySelector<HTMLFormElement>('#formularz-parowania')!;
  const code = root.querySelector<HTMLInputElement>('#kod')!;
  const name = root.querySelector<HTMLInputElement>('#nazwa')!;
  const errorMessage = root.querySelector<HTMLElement>('#blad-parowania')!;
  const button = root.querySelector<HTMLButtonElement>('#przycisk-parowania')!;
  for (const modeTab of root.querySelectorAll<HTMLButtonElement>('[data-tryb]')) {
    modeTab.addEventListener('click', () => {
      const next = modeTab.dataset.mode as PairingMode;
      if (next === mode) return;
      mountPairing(app, root, undefined, next);
      root.querySelector<HTMLButtonElement>(`[data-tryb="${next}"]`)?.focus();
    });
  }
  const validator = attachValidation(form, { code: [required, pairingCode], name: [required, length(2, 60)] });
  code.addEventListener('input', () => {
    const position = code.selectionStart ?? code.value.length;
    code.value = code.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    code.setSelectionRange(position, position);
  });
  form.addEventListener('submit', async (eventValue) => {
    eventValue.preventDefault();
    errorMessage.innerHTML = '';
    if (!validator.validateAll()) return; // komunikaty pod polami, ognisko na pierwszym błędnym polu
    const cleanCode = cleanPairingCode(code.value);
    button.classList.add('too-btn--laduje');
    button.disabled = true;
    try {
      await app.pair(cleanCode, name.value.trim());
    } catch (e) {
      button.classList.remove('too-btn--laduje');
      button.disabled = false;
      errorMessage.innerHTML = error(e instanceof ErrorHandlers ? p.noSupport : pairingErrorDescription(e, p.errorGeneral));
      code.focus();
    }
  });
  code.focus();
}
