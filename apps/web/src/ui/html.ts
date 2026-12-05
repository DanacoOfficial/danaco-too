// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/html.ts
// Responsibility:   Implements html.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Programy szablonów: ucieczka znaków, ikony (zestaw too-icons.svg), plakietki i formatowanie czasu.
import { TEXT } from '../text/pl.ts';

const CHARS: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(text: unknown): string {
  return String(text ?? '').replace(/[&<>"']/g, (z) => CHARS[z]!);
}

export const ICON_SPRITE = '/too-icons.svg';

/** Funkcja zwraca ikonę z zestawu (`#i-<nazwa>` w too-icons.svg), obrys 1,75 px; `small` = 16 px. */
export function icon(name: string, small = false): string {
  return `<too-icon nazwa="${escapeHtml(name)}"${small ? ' mala' : ''}></too-icon>`;
}

/** Rejestruje komponenty `too-*` (element <too-icon nazwa="…" [mala]>); wywoływane w przeglądarce. */
export function registerComponents(): void {
  if (customElements.get('too-icon')) return;
  class TooIcon extends HTMLElement {
    static get observedAttributes(): string[] {
      return ['name', 'small'];
    }
    connectedCallback(): void {
      this.render();
    }
    attributeChangedCallback(): void {
      this.render();
    }
    private render(): void {
      const small = this.hasAttribute('small');
      this.innerHTML = `<svg class="too-i${small ? ' too-i--s' : ''}" aria-hidden="true"><use href="${ICON_SPRITE}#i-${escapeHtml(this.getAttribute('name') ?? '')}"/></svg>`;
    }
  }
  customElements.define('too-icon', TooIcon);
}

export type BadgeKind = 'ok' | 'warning' | 'error' | 'accent' | 'too' | 'decision' | '';

/** Funkcja zwraca plakietkę stanu, zawsze z tekstem (nie samym kolorem). Parametr `withoutDot` jest przeznaczony dla liczników. */
export function badge(kind: BadgeKind, text: string, withoutDot = false): string {
  return `<span class="too-badge${kind ? ` too-plakietka--${kind}` : ''}${withoutDot ? ' too-badge--without-dots' : ''}">${escapeHtml(text)}</span>`;
}

export function shortDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function hour(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

/** Funkcja zwraca czas względny dla list: „dziś 09:41”, „wczoraj”, „13.10”. */
export function relativeTime(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x: Date): number => Math.floor(new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() / 86_400_000);
  const difference = day(now) - day(d);
  if (difference === 0) return hour(iso);
  if (difference === 1) return TEXT.general.yesterday;
  return d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
}

/** Kwota w złotych z przecinkiem; przeliczenie z USD według stałego kursu nie jest robione — wartości pokazujemy w USD. */
export function usd(amount: number | undefined): string {
  return `${(amount ?? 0).toFixed(2).replace('.', ',')} USD`;
}

export function initials(name: string): string {
  const parts = name.replace(/[<>@.].*$/, '').trim().split(/\s+/).filter(Boolean);
  const letters = parts.length >= 2 ? parts[0]![0]! + parts[1]![0]! : (parts[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}

export function skeletonState(): string {
  return `<div class="too-card app-skeleton" aria-busy="true" aria-label="${escapeHtml(TEXT.general.loading)}"><div class="too-skeleton" style="width:40%"></div><div class="too-skeleton" style="width:92%"></div><div class="too-skeleton" style="width:76%"></div></div>`;
}

/** Komunikat błędu: co się stało, co zrobić, opcjonalny przycisk ponowienia i gotowy HTML bloku „Szczegóły”. */
export function errorMessage(title: string, description: string, action?: string, detailsHtml = ''): string {
  return `<div class="too-message too-message--error" role="alert">${icon('warning')}<div><div class="too-message__title">${escapeHtml(title)}</div><div class="too-message__description">${escapeHtml(description)}</div>${detailsHtml}${
    action ? `<button class="too-btn too-btn--secondary too-btn--small" type="button" data-action="${escapeHtml(action)}" style="margin-top:10px">${escapeHtml(TEXT.general.tryAgain)}</button>` : ''}</div></div>`;
}

export function emptyState(iconName: string, title: string, description: string): string {
  return `<div class="app-empty">${icon(iconName)}<h3>${escapeHtml(title)}</h3><p>${escapeHtml(description)}</p></div>`;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
