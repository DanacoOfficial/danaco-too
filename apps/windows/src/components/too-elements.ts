// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/components/too-elements.ts
// Responsibility:   Implements too-elements.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Komponenty interfejsu (przedrostek too-). Czyste funkcje budujące DOM.
import type { DecisionInfo } from '@danaco-too/contract';
import type { MessageUi } from '../lib/chat';
import { el } from '../lib/dom';
import type { ConnectionState } from '../lib/ws';
import { STATE_LABELS } from '../lib/session';

export function tooMessage(w: MessageUi): HTMLElement {
  const bubble = el(
    'div',
    { class: `too-message too-message--${w.role}`, 'data-testid': 'message', 'data-role': w.role },
    el('div', { class: 'too-message__text' }, w.text || '…'),
    w.status === 'ongoing' ? el('span', { class: 'too-cursor', 'aria-hidden': 'true' }) : null,
    w.status === 'interrupted' ? el('div', { class: 'too-message__state' }, 'Odpowiedź przerwana') : null,
    w.status === 'failed' ? el('div', { class: 'too-message__state too-message__state--error' }, 'Odpowiedź nie powiodła się') : null,
  );
  return bubble;
}

export function tooStatusBar(s: ConnectionState): HTMLElement {
  const className = s === 'connected' ? 'ok' : s === 'offline' || s === 'revoked' ? 'error' : 'warning';
  return el(
    'span',
    { class: `too-badge too-badge--${className}`, 'data-testid': 'connection-state', role: 'status' },
    STATE_LABELS[s],
  );
}

export function tooDecisionCard(d: DecisionInfo, onOpen: (d: DecisionInfo) => void): HTMLElement {
  const button = el('button', { class: 'too-button too-button--small', type: 'button' }, 'Otwórz');
  button.addEventListener('click', () => onOpen(d));
  return el(
    'article',
    { class: `too-card too-card--decision${d.irreversible ? ' too-card--critical' : ''}`, 'data-testid': 'decision-card' },
    el('div', { class: 'too-card__label' }, d.irreversible ? 'Decyzja nieodwracalna' : 'Decyzja'),
    el('h3', { class: 'too-card__title' }, d.title),
    el('p', { class: 'too-card__description' }, d.summary),
    button,
  );
}

export function tooEmptyState(text: string): HTMLElement {
  return el('p', { class: 'too-empty' }, text);
}

export function tooError(text: string): HTMLElement {
  return el('div', { class: 'too-error', role: 'alert' }, text);
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
