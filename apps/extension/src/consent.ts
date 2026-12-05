// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/consent.ts
// Responsibility:   Implements consent.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Karta zgody na mikrofon. Panel boczny (i sidebar Firefoksa) nie pokazuje pytania przeglądarki o zgodę, więc panel otwiera
// tę stronę rozszerzenia w zwykłej karcie: zgoda udzielona tutaj obowiązuje dla całego rozszerzenia (to samo pochodzenie).
// Po zgodzie karta zapisuje sygnał w chrome.storage.session (panel zaczyna słuchać) i zamyka się sama.
import { TEXT } from '../../web/src/text/pl.ts';
import { h, icon, message, clear } from './lib/dom.ts';
import { microphoneError } from './lib/voice-logic.ts';
import { loadTheme, applyTheme } from './lib/browser.ts';
import { VOICE_CONSENT_KEY } from './lib/signals.ts';

const G = TEXT.deviceFeatures.voice;
const root = document.getElementById('app')!;

function render(state?: HTMLElement): void {
  const button = h('button', { class: 'btn btn--main', type: 'button', id: 'allow' }, icon('microphone', true), G.consentButton);
  button.addEventListener('click', () => { void ask(button); });
  clear(root, h('main', { class: 'card consent-microphone__card' },
    h('div', { class: 'consent-microphone__head' }, h('img', { src: 'appearance/symbol.svg', alt: '', width: '40', height: '40' }), h('h1', {}, G.consentTitle)),
    h('p', {}, G.consentDescription),
    h('div', { id: 'result', 'aria-live': 'polite' }, state ?? null),
    button));
  button.focus();
}

async function ask(button: HTMLButtonElement): Promise<void> {
  const result = document.getElementById('result')!;
  button.disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((s) => s.stop());
    clear(result, message('info', G.consentGranted));
    button.hidden = true;
    await chrome.storage.session.set({ [VOICE_CONSENT_KEY]: Date.now() });
    setTimeout(() => window.close(), 1_500);
  } catch (e) {
    button.disabled = false;
    let state: PermissionState | 'unknown' = 'unknown';
    try { state = (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state; } catch { /* Firefox zgłasza tu wyjątek, więc stan pozostaje nieznany. */ }
    // Tu przeglądarka pokazała pytanie — odmowa jest ostateczna, nie odsyłamy do kolejnej karty.
    const { message: k } = microphoneError(e instanceof DOMException ? e.name : 'Error', state === 'prompt' ? 'denied' : state === 'unknown' ? 'denied' : state);
    clear(result, message('error', k.title, k.description));
  }
}

void loadTheme().then(applyTheme);
document.title = `${G.consentTitle} · Danaco Too`;
render();

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
