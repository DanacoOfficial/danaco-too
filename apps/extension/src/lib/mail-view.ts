// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/mail-view.ts
// Responsibility:   Renders the mail view of the side panel with thread summaries.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
/**
 * Moduł realizuje pomoc w poczcie (ADR-0003): panel pokazuje wiadomości z rdzenia (GET /api/mail), a „Streść” wysyła do rdzenia tylko
 * numer wiadomości (POST /api/mail/{id}/summary). Treść wątku pobiera rdzeń przez JMAP, więc nie przechodzi przez
 * przeglądarkę. Tekst wiadomości i streszczenia trafia do dokumentu wyłącznie jako textContent.
 */
import type { MailMessageInfo, MailSummary } from '@danaco-too/contract';
import type { CoreClient } from '../../../web/src/core/client.ts';
import { h, icon, message, badge, clear } from './dom.ts';

export interface MailViewHooks {
  header: () => HTMLElement;
  back: () => void;
  toast: (text: string) => void;
}

const LABELS: Record<string, string> = { urgent: 'Pilne', important: 'Ważne', info: 'Informacja', noise: 'Szum' };
const MAIL_LIMIT = 20;

function received(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Funkcja rysuje widok poczty w miejscu rozmowy; powrót odtwarza ekran rozmowy przez `hooks.back`. */
export function mailScreen(root: HTMLElement, client: CoreClient, hooks: MailViewHooks): void {
  const summaries = new Map<number, MailSummary | null>();
  let messages: MailMessageInfo[] = [];
  const list = h('div', { class: 'mail-list', id: 'mail-list', 'aria-live': 'polite', 'aria-busy': 'true' });
  const unreadOnly = h('input', { type: 'checkbox', id: 'mail-unread' });
  clear(root,
    hooks.header(),
    h('main', { class: 'mail', id: 'content' },
      h('div', { class: 'mail__head' },
        h('button', { class: 'btn btn--quiet btn--small mail__back', type: 'button', 'data-mail': 'back' }, icon('arrow', true), 'Rozmowa'),
        h('h2', { class: 'mail__title' }, 'Poczta'),
        h('label', { class: 'choice' }, unreadOnly, h('span', {}, 'Tylko nieprzeczytane'))),
      h('p', { class: 'mail__note' }, 'Streszczenie przygotowuje serwer z treści pobranej ze skrzynki; przeglądarka przekazuje tylko numer wiadomości.'),
      h('div', { id: 'toast', class: 'toast', 'aria-live': 'assertive' }),
      list));

  function row(m: MailMessageInfo): HTMLElement {
    const summary = summaries.get(m.id);
    const action = summary === undefined
      ? h('button', { class: 'btn btn--secondary btn--small', type: 'button', 'data-mail': 'summary', 'data-id': String(m.id) }, 'Streść')
      : summary === null ? h('button', { class: 'btn btn--secondary btn--small', type: 'button', disabled: true, 'aria-busy': 'true' }, 'Streszczanie…') : null;
    return h('article', { class: 'mail-item', 'data-message': String(m.id) },
      h('div', { class: 'mail-item__head' },
        h('span', { class: 'mail-item__sender truncate' }, m.senderName || m.sender),
        h('span', { class: 'mail-item__time' }, received(m.receivedAt))),
      h('div', { class: 'mail-item__subject' }, m.subject || '(bez tematu)'),
      h('div', { class: 'mail-item__meta' }, badge(m.label === 'urgent' ? 'warning' : m.label === 'important' ? 'accent' : '', LABELS[m.label] ?? m.label),
        m.unread ? badge('decision', 'Nowa') : null, action),
      summary ? h('div', { class: 'mail-item__summary', 'data-summary': String(m.id) },
        h('div', { class: 'mail-item__summary-title' }, 'Streszczenie'), summary.summary,
        summary.source === 'snippet' ? h('div', { class: 'mail-item__summary-note' }, 'Asystent jest teraz niedostępny, więc widać początek wiadomości.') : null) : null);
  }

  function render(): void {
    list.setAttribute('aria-busy', 'false');
    clear(list, ...(messages.length ? messages.map(row) : [h('p', { class: 'mail__empty' }, unreadOnly.checked ? 'Brak nieprzeczytanych wiadomości.' : 'Brak wiadomości.')]));
  }

  async function load(): Promise<void> {
    list.setAttribute('aria-busy', 'true');
    try {
      messages = (await client.mail(undefined, unreadOnly.checked, MAIL_LIMIT)).items;
      render();
    } catch (error) {
      list.setAttribute('aria-busy', 'false');
      clear(list, message('error', 'Nie udało się pobrać poczty', error instanceof Error ? error.message : undefined,
        h('button', { class: 'btn btn--quiet btn--small', type: 'button', 'data-mail': 'retry' }, 'Spróbuj ponownie')));
    }
  }

  const main = root.querySelector('main')!;
  main.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-mail]');
    switch (button?.dataset['mail']) {
      case 'back': hooks.back(); break;
      case 'retry': void load(); break;
      case 'summary': {
        const id = Number(button!.dataset['id']);
        summaries.set(id, null);
        render();
        void client.mailSummary(id).then((s) => { summaries.set(id, s); }).catch((error: unknown) => {
          summaries.delete(id);
          hooks.toast(error instanceof Error ? `Nie udało się streścić wątku: ${error.message}` : 'Nie udało się streścić wątku.');
        }).finally(render);
        break;
      }
      default: break;
    }
  });
  unreadOnly.addEventListener('change', () => { void load(); });
  void load();
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
