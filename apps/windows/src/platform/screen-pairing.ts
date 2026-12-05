// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/platform/screen-pairing.ts
// Responsibility:   Implements screen-pairing.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Podmiana ekranu parowania klienta webowego (apps/web/src/ui/screen-pairing.ts) w aplikacji Windows: ten sam układ,
// komponenty too-* i teksty TEXT.pairing (contracts/schemas/text-pl.json). Własne są tylko treści o komputerze:
// klucz w Menedżerze poświadczeń Windows zamiast WebCrypto i pełny zakres urządzenia (poziom „full”).
// Ekran jest zarazem kreatorem pierwszego uruchomienia: opcjonalny autostart i przybornik krawędzi (TEXT.deviceFeatures).
import { errorDescription, type ErrorDescription } from '../../../web/src/text/errors.ts';
import { TEXT } from '../../../web/src/text/pl.ts';
import { escapeHtml, icon } from '../../../web/src/ui/html.ts';
import { detailsBlock } from '../../../web/src/ui/text-html.ts';
import type { App } from '../../../web/src/ui/types.ts';
import { cleanPairingCode, length, pairingCode, attachValidation, required } from '../../../web/src/ui/validation.ts';
import { invoke } from '@tauri-apps/api/core';
import { log } from './native.ts';

const PU = TEXT.deviceFeatures.firstRun;
const H = TEXT.deviceFeatures.hello;

/** Funkcja stosuje wybory kreatora po udanym parowaniu (autostart: wpis HKCU\…\Run; przybornik: ustawienia aplikacji). */
async function applyFirstRun(autostart: boolean, toolbox: boolean): Promise<void> {
  try {
    await invoke('autostart_set', { enabled: autostart });
    await invoke('configure_toolbox', { enabled: toolbox });
    log(`pierwsze uruchomienie: autostart ${autostart}, przybornik ${toolbox}`);
  } catch (e) {
    log(`pierwsze uruchomienie: błąd ${String(e).slice(0, 160)}`);
  }
}

// Moduł zastępuje oryginał dla importów z apps/web/src, więc eksportuje wszystko, czego tam się z niego używa.
export { ErrorHandlers, initialMode, type PairingMode } from '../../../web/src/ui/screen-pairing.ts';

/** Treści, którymi komputer różni się od przeglądarki; reszta ekranu pochodzi z TEXT.pairing. */
export const COMPUTER_TEXT = {
  title: 'Połącz ten komputer z',
  defaultName: 'Danaco Too · Windows',
  nameDescription: 'Pod tą nazwą komputer pojawi się na liście urządzeń.',
  securityDescription: 'Ten komputer otrzyma własny klucz zabezpieczeń zapisany w Menedżerze poświadczeń Windows. Klucz zostaje na tym urządzeniu i nie trafia na serwer.',
  securityDetails: 'Klucz podpisu Ed25519 w Menedżerze poświadczeń Windows tego konta (poświadczenie „Danaco Too/device”). Serwer zapisuje tylko klucz publiczny, po sprawdzeniu jednorazowego kodu parowania.',
  scopeDescription: 'Na komputerze dostępne są rozmowa, pamięć, kontekst, wiadomości, decyzje, autonomia i zarządzanie dostępami.',
} as const;

function error(b: Partial<ErrorDescription> & { title: string }): string {
  return `<div class="too-message too-message--error" role="alert">${icon('warning')}<div><div class="too-message__title">${escapeHtml(b.title)}</div>${b.description ? `<div class="too-message__description">${escapeHtml(b.description)}</div>` : ''}${detailsBlock(b.details)}</div></div>`;
}

export function mountPairing(app: App, root: HTMLElement, message?: string): void {
  const p = TEXT.pairing;
  const k = COMPUTER_TEXT;
  root.innerHTML = `
    <div class="app-pairing__column too-pairing">
      ${message ? error({ title: message }) : ''}
      <p class="too-eyebrow">${escapeHtml(p.kicker)}</p>
      <h1 class="app-pairing__title">${escapeHtml(k.title)} <span class="too-aurora-text">Danaco&nbsp;Too</span></h1>
      <div class="too-card app-pairing__card">
        <h3>${escapeHtml(p.securityTitle)}</h3>
        <p>${escapeHtml(k.securityDescription)}</p>
        ${detailsBlock(k.securityDetails)}
      </div>
      <form class="too-card app-pairing__card app-form" id="form-pairing" novalidate>
        <div class="too-field"><label for="code">${escapeHtml(p.codeLabel)}</label>
          <input class="app-field-code" id="code" name="code" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="${escapeHtml(p.codeHint)}" aria-describedby="code-description" required data-testid="code-pairing">
          <span class="too-field__message" id="code-description">${escapeHtml(p.codeDescription)}</span></div>
        <div class="too-field"><label for="name">${escapeHtml(p.nameLabel)}</label>
          <input id="name" name="name" autocomplete="off" maxlength="60" value="${escapeHtml(k.defaultName)}" aria-describedby="name-description" required>
          <span class="too-field__message" id="name-description">${escapeHtml(k.nameDescription)}</span></div>
        <fieldset class="app-first" id="first-launch" data-testid="first-launch">
          <legend>${escapeHtml(PU.title)}</legend>
          <label class="app-first__choice"><input type="checkbox" id="first-autostart" data-testid="first-autostart">
            <span>${escapeHtml(PU.autostart)}<span class="app-first__description">${escapeHtml(PU.autostartDescription)}</span></span></label>
          <label class="app-first__choice"><input type="checkbox" id="first-toolbox" data-testid="first-toolbox">
            <span>${escapeHtml(PU.toolbox)}<span class="app-first__description">${escapeHtml(PU.toolboxDescription.replace('{shortcut}', 'Ctrl+Alt+P'))}</span></span></label>
        </fieldset>
        <div id="error-pairing" role="alert" aria-live="assertive"></div>
        <div><button class="too-btn too-btn--main too-btn--large" type="submit" id="button-pairing" data-testid="button-pairing">${escapeHtml(p.button)}</button></div>
      </form>
      <div class="too-card app-pairing__card">
        <h3>${icon('shield', true)} ${escapeHtml(p.codeSourceTitle)}</h3>
        <p>${escapeHtml(p.codeSourceDescription)}</p>
        <p>${escapeHtml(k.scopeDescription)}</p>
        ${detailsBlock(p.codeSourceDetails)}
      </div>
    </div>`;
  const form = root.querySelector<HTMLFormElement>('#form-pairing')!;
  const code = root.querySelector<HTMLInputElement>('#code')!;
  const name = root.querySelector<HTMLInputElement>('#name')!;
  const errorMessage = root.querySelector<HTMLElement>('#error-pairing')!;
  const button = root.querySelector<HTMLButtonElement>('#button-pairing')!;
  const autostart = root.querySelector<HTMLInputElement>('#first-autostart')!;
  const toolbox = root.querySelector<HTMLInputElement>('#first-toolbox')!;
  // Stan bieżący (ponowne parowanie nie wyłącza tego, co już włączono).
  void invoke<boolean>('autostart_state').then((w) => { autostart.checked = w; }).catch(() => undefined);
  void invoke<{ enabled: boolean }>('get_toolbox_state').then((s) => { toolbox.checked = s.enabled; }).catch(() => undefined);
  const validator = attachValidation(form, { code: [required, pairingCode], name: [required, length(2, 60)] });
  code.addEventListener('input', () => {
    const position = code.selectionStart ?? code.value.length;
    code.value = code.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    code.setSelectionRange(position, position);
  });
  form.addEventListener('submit', async (eventValue) => {
    eventValue.preventDefault();
    errorMessage.innerHTML = '';
    if (!validator.validateAll()) return; // Komunikaty pojawiają się pod polami (TEXT.validation), a ognisko trafia na pierwsze błędne pole.
    const cleanCode = cleanPairingCode(code.value);
    button.classList.add('too-btn--loading');
    button.disabled = true;
    const choices = { autostart: autostart.checked, toolbox: toolbox.checked };
    try {
      await app.pair(cleanCode, name.value.trim());
      await applyFirstRun(choices.autostart, choices.toolbox);
    } catch (e) {
      button.classList.remove('too-btn--loading');
      button.disabled = false;
      // Odmowa w Windows Hello albo w oknie potwierdzenia daje komunikat warstwy natywnej zamiast ogólnego błędu parowania.
      errorMessage.innerHTML = String(e).includes(H.refusal) ? error({ title: H.refusal, description: H.refusalDescription }) : error(errorDescription(e, p.errorGeneral));
      code.focus();
    }
  });
  code.focus();
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
