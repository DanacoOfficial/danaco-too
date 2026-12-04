// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Komponenty interfejsu (przedrostek too-). Czyste funkcje budujące DOM.
import type { DecisionInfo } from '@danaco-too/contract';
import type { WiadomoscUi } from '../lib/chat';
import { el } from '../lib/dom';
import type { StanPolaczenia } from '../lib/ws';
import { ETYKIETY_STANU } from '../lib/session';

export function tooWiadomosc(w: WiadomoscUi): HTMLElement {
  const dymek = el(
    'div',
    { class: `too-wiadomosc too-wiadomosc--${w.rola}`, 'data-testid': 'wiadomosc', 'data-rola': w.rola },
    el('div', { class: 'too-wiadomosc__tekst' }, w.tekst || '…'),
    w.status === 'trwa' ? el('span', { class: 'too-kursor', 'aria-hidden': 'true' }) : null,
    w.status === 'interrupted' ? el('div', { class: 'too-wiadomosc__stan' }, 'Odpowiedź przerwana') : null,
    w.status === 'failed' ? el('div', { class: 'too-wiadomosc__stan too-wiadomosc__stan--blad' }, 'Odpowiedź nie powiodła się') : null,
  );
  return dymek;
}

export function tooPasekStanu(s: StanPolaczenia): HTMLElement {
  const klasa = s === 'polaczono' ? 'ok' : s === 'offline' || s === 'odwolane' ? 'blad' : 'uwaga';
  return el(
    'span',
    { class: `too-plakietka too-plakietka--${klasa}`, 'data-testid': 'stan-polaczenia', role: 'status' },
    ETYKIETY_STANU[s],
  );
}

export function tooKartaDecyzji(d: DecisionInfo, naOtworz: (d: DecisionInfo) => void): HTMLElement {
  const przycisk = el('button', { class: 'too-przycisk too-przycisk--maly', type: 'button' }, 'Otwórz');
  przycisk.addEventListener('click', () => naOtworz(d));
  return el(
    'article',
    { class: `too-karta too-karta--decyzja${d.irreversible ? ' too-karta--krytyczna' : ''}`, 'data-testid': 'karta-decyzji' },
    el('div', { class: 'too-karta__etykieta' }, d.irreversible ? 'Decyzja nieodwracalna' : 'Decyzja'),
    el('h3', { class: 'too-karta__tytul' }, d.title),
    el('p', { class: 'too-karta__opis' }, d.summary),
    przycisk,
  );
}

export function tooPustyStan(tekst: string): HTMLElement {
  return el('p', { class: 'too-pusty' }, tekst);
}

export function tooBlad(tekst: string): HTMLElement {
  return el('div', { class: 'too-blad', role: 'alert' }, tekst);
}
