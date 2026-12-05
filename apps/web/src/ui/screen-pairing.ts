// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-pairing.ts
// Responsibility:   Implements screen-pairing.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Ekran parowania: kod jednorazowy + klucz Ed25519 tej przeglądarki (niewyeksportowywalny). Teksty: TEKST.parowanie.
// Dwa tryby z tym samym formularzem: „Pierwsze urządzenie” (kod rejestracji wydany na serwerze przez Danaco Official,
// `python -m danaco_too.admin pair`) i „Kolejne urządzenie” (kod parowania z już sparowanego telefonu lub komputera).
// Rdzeń przyjmuje oba kody tą samą trasą rejestracji; tryby różnią się wyłącznie objaśnieniem, skąd wziąć kod.
import { pairingErrorDescription, type ErrorDescription } from '../text/errors.ts';
import { TEXT } from '../text/pl.ts';
import { escapeHtml, icon } from './html.ts';
import { detailsBlock } from './text-html.ts';
import type { App } from './types.ts';
import { cleanPairingCode, length, pairingCode, attachValidation, required } from './validation.ts';

function suggestedName(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : TEXT.pairing.defaultName;
  const system = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${browser}${system ? ` · ${system}` : ''}`;
}

/** Klasa opisuje przeglądarkę bez podpisów Ed25519 w WebCrypto, zgłaszaną przez `Aplikacja.sparuj`. */
export class ErrorHandlers extends Error {
  constructor() {
    super(TEXT.pairing.noSupport.details);
    this.name = 'ErrorHandlers';
  }
}

function error(b: Partial<ErrorDescription> & { title: string }): string {
  return `<div class="too-message too-message--error" role="alert">${icon('warning')}<div><div class="too-message__title">${escapeHtml(b.title)}</div>${b.description ? `<div class="too-message__description">${escapeHtml(b.description)}</div>` : ''}${detailsBlock(b.details)}</div></div>`;
}

export type PairingMode = 'first' | 'next';

/** Tryb początkowy: ponowne parowanie (jest komunikat o odłączeniu) — „Kolejne urządzenie”, w pozostałych przypadkach „Pierwsze urządzenie”. */
export function initialMode(message: string | undefined, hash: string): PairingMode {
  if (/^#\/?pierwsze-urzadzenie$/.test(hash)) return 'first';
  if (/^#\/?kolejne-urzadzenie$/.test(hash)) return 'next';
  return message ? 'next' : 'first';
}

export function mountPairing(app: App, root: HTMLElement, message?: string, mode: PairingMode = initialMode(message, location.hash)): void {
  const p = TEXT.pairing;
  const first = mode === 'first';
  const tab = (t: PairingMode, name: string): string =>
    `<button type="button" data-mode="${t}" aria-pressed="${t === mode}">${escapeHtml(name)}</button>`;
  const howToObtain = first
    ? `<ol class="app-pairing__steps">${p.firstSteps.map((k) => `<li>${escapeHtml(k)}</li>`).join('')}</ol>${detailsBlock(p.firstDetails)}`
    : `<p>${escapeHtml(p.codeSourceDescription)}</p><p>${escapeHtml(p.scopeDescription)}</p>${detailsBlock(p.codeSourceDetails)}`;
  root.innerHTML = `
    <div class="app-pairing__column too-pairing">
      ${message ? error({ title: message }) : ''}
      <div class="too-tabs app-pairing__modes" role="group" aria-label="${escapeHtml(p.modesAria)}">${tab('first', p.modeFirst)}${tab('next', p.modeNext)}</div>
      <p class="too-eyebrow">${escapeHtml(first ? p.firstOverline : p.kicker)}</p>
      <h1 class="app-pairing__title">${escapeHtml(first ? p.firstTitle : p.title)} <span class="too-aurora-text">Danaco&nbsp;Too</span></h1>
      <p class="app-pairing__intro">${escapeHtml(first ? p.firstIntro : p.nextIntro)}</p>
      <div class="too-card app-pairing__card">
        <h3>${escapeHtml(p.securityTitle)}</h3>
        <p>${escapeHtml(p.securityDescription)}</p>
        ${detailsBlock(p.securityDetails)}
      </div>
      <form class="too-card app-pairing__card app-form" id="form-pairing" novalidate>
        <div class="too-field"><label for="code">${escapeHtml(first ? p.firstCodeLabel : p.codeLabel)}</label>
          <input class="app-field-code" id="code" name="code" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="${escapeHtml(p.codeHint)}" aria-describedby="code-description" required>
          <span class="too-field__message" id="code-description">${escapeHtml(p.codeDescription)}</span></div>
        <div class="too-field"><label for="name">${escapeHtml(p.nameLabel)}</label>
          <input id="name" name="name" autocomplete="off" maxlength="60" value="${escapeHtml(suggestedName())}" aria-describedby="name-description" required>
          <span class="too-field__message" id="name-description">${escapeHtml(p.nameDescription)}</span></div>
        <div id="error-pairing" role="alert" aria-live="assertive"></div>
        <div><button class="too-btn too-btn--main too-btn--large" type="submit" id="button-pairing">${escapeHtml(first ? p.firstButton : p.button)}</button></div>
      </form>
      <div class="too-card app-pairing__card">
        <h3>${icon('shield', true)} ${escapeHtml(p.codeSourceTitle)}</h3>
        ${howToObtain}
      </div>
    </div>`;
  const form = root.querySelector<HTMLFormElement>('#form-pairing')!;
  const code = root.querySelector<HTMLInputElement>('#code')!;
  const name = root.querySelector<HTMLInputElement>('#name')!;
  const errorMessage = root.querySelector<HTMLElement>('#error-pairing')!;
  const button = root.querySelector<HTMLButtonElement>('#button-pairing')!;
  for (const modeTab of root.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
    modeTab.addEventListener('click', () => {
      const next = modeTab.dataset.mode as PairingMode;
      if (next === mode) return;
      mountPairing(app, root, undefined, next);
      root.querySelector<HTMLButtonElement>(`[data-mode="${next}"]`)?.focus();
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
    if (!validator.validateAll()) return; // Komunikaty pojawiają się pod polami, a ognisko trafia na pierwsze błędne pole.
    const cleanCode = cleanPairingCode(code.value);
    button.classList.add('too-btn--loading');
    button.disabled = true;
    try {
      await app.pair(cleanCode, name.value.trim());
    } catch (e) {
      button.classList.remove('too-btn--loading');
      button.disabled = false;
      errorMessage.innerHTML = error(e instanceof ErrorHandlers ? p.noSupport : pairingErrorDescription(e, p.errorGeneral));
      code.focus();
    }
  });
  code.focus();
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
