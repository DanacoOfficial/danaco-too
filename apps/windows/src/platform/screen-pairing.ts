// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Podmiana ekranu parowania klienta webowego (apps/web/src/ui/screen-pairing.ts) w aplikacji Windows: ten sam układ,
// komponenty too-* i teksty TEKST.parowanie (contracts/schemas/text-pl.json). Własne są tylko treści o komputerze:
// klucz w Menedżerze poświadczeń Windows zamiast WebCrypto i pełny zakres urządzenia (poziom „full”).
// Ekran jest zarazem kreatorem pierwszego uruchomienia: opcjonalny autostart i przybornik krawędzi (TEKST.funkcjeUrzadzen).
import { errorDescription, type ErrorDescription } from '../../../web/src/text/errors.ts';
import { TEXT } from '../../../web/src/text/pl.ts';
import { esc, icon } from '../../../web/src/ui/html.ts';
import { detailsBlock } from '../../../web/src/ui/text-html.ts';
import type { App } from '../../../web/src/ui/types.ts';
import { cleanPairingCode, length, pairingCode, attachValidation, required } from '../../../web/src/ui/validation.ts';
import { invoke } from '@tauri-apps/api/core';
import { log } from './native.ts';

const PU = TEXT.deviceFeatures.firstRun;
const H = TEXT.deviceFeatures.hello;

/** Wybory kreatora stosowane po udanym parowaniu (autostart: wpis HKCU\…\Run; przybornik: ustawienia aplikacji). */
async function applyFirstRun(autostart: boolean, toolbox: boolean): Promise<void> {
  try {
    await invoke('autostart_ustaw', { enabled: autostart });
    await invoke('przybornik_ustaw', { enabled: toolbox });
    log(`pierwsze uruchomienie: autostart ${autostart}, przybornik ${toolbox}`);
  } catch (e) {
    log(`pierwsze uruchomienie: błąd ${String(e).slice(0, 160)}`);
  }
}

// Moduł zastępuje oryginał dla importów z apps/web/src, więc eksportuje wszystko, czego tam się z niego używa.
export { ErrorHandlers, initialMode, type PairingMode } from '../../../web/src/ui/screen-pairing.ts';

/** Treści, którymi komputer różni się od przeglądarki; reszta ekranu pochodzi z TEKST.parowanie. */
export const COMPUTER_TEXT = {
  title: 'Połącz ten komputer z',
  defaultName: 'Danaco Too · Windows',
  nameDescription: 'Pod tą nazwą komputer pojawi się na liście urządzeń.',
  securityDescription: 'Ten komputer otrzyma własny klucz zabezpieczeń zapisany w Menedżerze poświadczeń Windows. Klucz zostaje na tym urządzeniu i nie trafia na serwer.',
  securityDetails: 'Klucz podpisu Ed25519 w Menedżerze poświadczeń Windows tego konta (poświadczenie „Danaco Too/urzadzenie”). Serwer zapisuje tylko klucz publiczny, po sprawdzeniu jednorazowego kodu parowania.',
  scopeDescription: 'Na komputerze dostępne są rozmowa, pamięć, kontekst, wiadomości, decyzje, autonomia i zarządzanie dostępami.',
} as const;

function error(b: Partial<ErrorDescription> & { title: string }): string {
  return `<div class="too-komunikat too-komunikat--blad" role="alert">${icon('uwaga')}<div><div class="too-komunikat__tytul">${esc(b.title)}</div>${b.description ? `<div class="too-komunikat__opis">${esc(b.description)}</div>` : ''}${detailsBlock(b.details)}</div></div>`;
}

export function mountPairing(app: App, root: HTMLElement, message?: string): void {
  const p = TEXT.pairing;
  const k = COMPUTER_TEXT;
  root.innerHTML = `
    <div class="app-parowanie__kolumna too-parowanie">
      ${message ? error({ title: message }) : ''}
      <p class="too-nadtytul">${esc(p.kicker)}</p>
      <h1 class="app-parowanie__tytul">${esc(k.title)} <span class="too-zorza-tekst">Danaco&nbsp;Too</span></h1>
      <div class="too-karta app-parowanie__karta">
        <h3>${esc(p.securityTitle)}</h3>
        <p>${esc(k.securityDescription)}</p>
        ${detailsBlock(k.securityDetails)}
      </div>
      <form class="too-karta app-parowanie__karta app-formularz" id="formularz-parowania" novalidate>
        <div class="too-pole"><label for="kod">${esc(p.codeLabel)}</label>
          <input class="app-pole-kod" id="kod" name="kod" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" placeholder="${esc(p.codeHint)}" aria-describedby="kod-opis" required data-testid="kod-parowania">
          <span class="too-pole__komunikat" id="kod-opis">${esc(p.codeDescription)}</span></div>
        <div class="too-pole"><label for="nazwa">${esc(p.nameLabel)}</label>
          <input id="nazwa" name="nazwa" autocomplete="off" maxlength="60" value="${esc(k.defaultName)}" aria-describedby="nazwa-opis" required>
          <span class="too-pole__komunikat" id="nazwa-opis">${esc(k.nameDescription)}</span></div>
        <fieldset class="app-pierwsze" id="pierwsze-uruchomienie" data-testid="pierwsze-uruchomienie">
          <legend>${esc(PU.title)}</legend>
          <label class="app-pierwsze__wybor"><input type="checkbox" id="pierwsze-autostart" data-testid="pierwsze-autostart">
            <span>${esc(PU.autostart)}<span class="app-pierwsze__opis">${esc(PU.autostartDescription)}</span></span></label>
          <label class="app-pierwsze__wybor"><input type="checkbox" id="pierwsze-przybornik" data-testid="pierwsze-przybornik">
            <span>${esc(PU.toolbox)}<span class="app-pierwsze__opis">${esc(PU.toolboxDescription.replace('{skrot}', 'Ctrl+Alt+P'))}</span></span></label>
        </fieldset>
        <div id="blad-parowania" role="alert" aria-live="assertive"></div>
        <div><button class="too-btn too-btn--glowny too-btn--duzy" type="submit" id="przycisk-parowania" data-testid="przycisk-parowania">${esc(p.button)}</button></div>
      </form>
      <div class="too-karta app-parowanie__karta">
        <h3>${icon('tarcza', true)} ${esc(p.codeSourceTitle)}</h3>
        <p>${esc(p.codeSourceDescription)}</p>
        <p>${esc(k.scopeDescription)}</p>
        ${detailsBlock(p.codeSourceDetails)}
      </div>
    </div>`;
  const form = root.querySelector<HTMLFormElement>('#formularz-parowania')!;
  const code = root.querySelector<HTMLInputElement>('#kod')!;
  const name = root.querySelector<HTMLInputElement>('#nazwa')!;
  const errorMessage = root.querySelector<HTMLElement>('#blad-parowania')!;
  const button = root.querySelector<HTMLButtonElement>('#przycisk-parowania')!;
  const autostart = root.querySelector<HTMLInputElement>('#pierwsze-autostart')!;
  const toolbox = root.querySelector<HTMLInputElement>('#pierwsze-przybornik')!;
  // stan bieżący (ponowne parowanie nie wyłącza tego, co już włączono)
  void invoke<boolean>('autostart_stan').then((w) => { autostart.checked = w; }).catch(() => undefined);
  void invoke<{ enabled: boolean }>('przybornik_stan').then((s) => { toolbox.checked = s.enabled; }).catch(() => undefined);
  const validator = attachValidation(form, { code: [required, pairingCode], name: [required, length(2, 60)] });
  code.addEventListener('input', () => {
    const position = code.selectionStart ?? code.value.length;
    code.value = code.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    code.setSelectionRange(position, position);
  });
  form.addEventListener('submit', async (eventValue) => {
    eventValue.preventDefault();
    errorMessage.innerHTML = '';
    if (!validator.validateAll()) return; // komunikaty pod polami (TEKST.walidacja), ognisko na pierwszym błędnym polu
    const cleanCode = cleanPairingCode(code.value);
    button.classList.add('too-btn--laduje');
    button.disabled = true;
    const choices = { autostart: autostart.checked, toolbox: toolbox.checked };
    try {
      await app.pair(cleanCode, name.value.trim());
      await applyFirstRun(choices.autostart, choices.toolbox);
    } catch (e) {
      button.classList.remove('too-btn--laduje');
      button.disabled = false;
      // odmowa w Windows Hello albo w oknie potwierdzenia — komunikat warstwy natywnej zamiast ogólnego błędu parowania
      errorMessage.innerHTML = String(e).includes(H.refusal) ? error({ title: H.refusal, description: H.refusalDescription }) : error(errorDescription(e, p.errorGeneral));
      code.focus();
    }
  });
  code.focus();
}
