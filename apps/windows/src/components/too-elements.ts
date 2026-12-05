// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Komponenty interfejsu (przedrostek too-). Czyste funkcje budujące DOM.
import type { DecisionInfo } from '@danaco-too/contract';
import type { MessageUi } from '../lib/chat';
import { el } from '../lib/dom';
import type { ConnectionState } from '../lib/ws';
import { STATE_LABELS } from '../lib/session';

export function tooMessage(w: MessageUi): HTMLElement {
  const bubble = el(
    'div',
    { class: `too-wiadomosc too-wiadomosc--${w.role}`, 'data-testid': 'wiadomosc', 'data-rola': w.role },
    el('div', { class: 'too-wiadomosc__tekst' }, w.text || '…'),
    w.status === 'trwa' ? el('span', { class: 'too-kursor', 'aria-hidden': 'true' }) : null,
    w.status === 'interrupted' ? el('div', { class: 'too-wiadomosc__stan' }, 'Odpowiedź przerwana') : null,
    w.status === 'failed' ? el('div', { class: 'too-wiadomosc__stan too-wiadomosc__stan--blad' }, 'Odpowiedź nie powiodła się') : null,
  );
  return bubble;
}

export function tooStatusBar(s: ConnectionState): HTMLElement {
  const className = s === 'polaczono' ? 'ok' : s === 'offline' || s === 'odwolane' ? 'blad' : 'uwaga';
  return el(
    'span',
    { class: `too-plakietka too-plakietka--${className}`, 'data-testid': 'stan-polaczenia', role: 'status' },
    STATE_LABELS[s],
  );
}

export function tooDecisionCard(d: DecisionInfo, onOpen: (d: DecisionInfo) => void): HTMLElement {
  const button = el('button', { class: 'too-przycisk too-przycisk--maly', type: 'button' }, 'Otwórz');
  button.addEventListener('click', () => onOpen(d));
  return el(
    'article',
    { class: `too-karta too-karta--decyzja${d.irreversible ? ' too-karta--krytyczna' : ''}`, 'data-testid': 'karta-decyzji' },
    el('div', { class: 'too-karta__etykieta' }, d.irreversible ? 'Decyzja nieodwracalna' : 'Decyzja'),
    el('h3', { class: 'too-karta__tytul' }, d.title),
    el('p', { class: 'too-karta__opis' }, d.summary),
    button,
  );
}

export function tooEmptyState(text: string): HTMLElement {
  return el('p', { class: 'too-pusty' }, text);
}

export function tooError(text: string): HTMLElement {
  return el('div', { class: 'too-blad', role: 'alert' }, text);
}
