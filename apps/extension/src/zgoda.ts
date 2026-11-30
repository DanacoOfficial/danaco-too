// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Karta zgody na mikrofon. Panel boczny (i sidebar Firefoksa) nie pokazuje pytania przeglądarki o zgodę, więc panel otwiera
// tę stronę rozszerzenia w zwykłej karcie: zgoda udzielona tutaj obowiązuje dla całego rozszerzenia (to samo pochodzenie).
// Po zgodzie karta zapisuje sygnał w chrome.storage.session (panel zaczyna słuchać) i zamyka się sama.
import { TEKST } from '../../web/src/tekst/pl.ts';
import { h, ikona, komunikat, wyczysc } from './lib/dom.ts';
import { bladMikrofonu } from './lib/glos-logika.ts';
import { wczytajMotyw, zastosujMotyw } from './lib/przegladarka.ts';
import { KLUCZ_ZGODY_GLOSU } from './lib/sygnaly.ts';

const G = TEKST.funkcjeUrzadzen.glos;
const korzen = document.getElementById('aplikacja')!;

function rysuj(stan?: HTMLElement): void {
  const przycisk = h('button', { class: 'btn btn--glowny', type: 'button', id: 'zezwol' }, ikona('mikrofon', true), G.zgodaPrzycisk);
  przycisk.addEventListener('click', () => { void popros(przycisk); });
  wyczysc(korzen, h('main', { class: 'karta zgoda-mikrofonu__karta' },
    h('div', { class: 'zgoda-mikrofonu__glowa' }, h('img', { src: 'wyglad/sygnet.svg', alt: '', width: '40', height: '40' }), h('h1', {}, G.zgodaTytul)),
    h('p', {}, G.zgodaOpis),
    h('div', { id: 'wynik', 'aria-live': 'polite' }, stan ?? null),
    przycisk));
  przycisk.focus();
}

async function popros(przycisk: HTMLButtonElement): Promise<void> {
  const wynik = document.getElementById('wynik')!;
  przycisk.disabled = true;
  try {
    const strumien = await navigator.mediaDevices.getUserMedia({ audio: true });
    strumien.getTracks().forEach((s) => s.stop());
    wyczysc(wynik, komunikat('info', G.zgodaUdzielona));
    przycisk.hidden = true;
    await chrome.storage.session.set({ [KLUCZ_ZGODY_GLOSU]: Date.now() });
    setTimeout(() => window.close(), 1_500);
  } catch (e) {
    przycisk.disabled = false;
    let stan: PermissionState | 'nieznany' = 'nieznany';
    try { stan = (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state; } catch { /* Firefox */ }
    // tu przeglądarka pokazała pytanie — odmowa jest ostateczna, nie odsyłamy do kolejnej karty
    const { komunikat: k } = bladMikrofonu(e instanceof DOMException ? e.name : 'Error', stan === 'prompt' ? 'denied' : stan === 'nieznany' ? 'denied' : stan);
    wyczysc(wynik, komunikat('blad', k.tytul, k.opis));
  }
}

void wczytajMotyw().then(zastosujMotyw);
document.title = `${G.zgodaTytul} · Danaco Too`;
rysuj();
