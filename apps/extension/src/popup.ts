// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/popup.ts
// Responsibility:   Implements popup.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Okienko akcji „Dziś”: data i powitanie, terminy dnia, liczby z rdzenia (decyzje, zatwierdzenia, poczta, agenci)
// i dwa przejścia: rozmowa w panelu oraz „zapytaj o tę stronę” (odczyt karty dzięki activeTab z kliknięcia ikony).
import type { ContextSnapshot, SystemSnapshot } from '@danaco-too/contract';
import { h, icon, message, badge, clear } from './lib/dom.ts';
import { dataWords, hour, when, inflection, greeting, deadlinesOfDay, dayRange, type Deadline } from './lib/today.ts';
import { activeTab, openPanel, loadTheme, applyTheme } from './lib/browser.ts';
import { CoreError, setIdentity, createClient, loadIdentity } from './lib/session.ts';
import { coreHost } from './lib/environment.ts';
import { CALENDAR_LIMIT } from './lib/config.ts';
import { submitQuery } from './lib/task.ts';

const client = createClient();
const root = document.getElementById('app')!;
let windowId: number | undefined;

function head(): HTMLElement {
  const now = new Date();
  return h('header', { class: 'today__head' },
    h('div', { class: 'today__mark' }, h('img', { src: 'appearance/symbol.svg', alt: '', width: '28', height: '28' }), h('span', {}, 'Danaco Too')),
    h('p', { class: 'eyebrow' }, `${greeting(now)} · dziś`),
    h('h1', { class: 'today__data' }, dataWords(now)));
}

function actions(loggedIn: boolean): HTMLElement {
  const openButton = h('button', { class: 'btn btn--main btn--full', type: 'button', id: 'open-conversation' }, icon('conversation', true), loggedIn ? 'Otwórz rozmowę' : 'Zaloguj się w panelu');
  openButton.addEventListener('click', () => { void openPanel(windowId).then(() => window.close()); });
  if (!loggedIn) return h('div', { class: 'today__actions' }, openButton);
  const page = h('button', { class: 'btn btn--secondary btn--full', type: 'button', id: 'ask-page' }, icon('browser', true), 'Zapytaj o tę stronę');
  page.addEventListener('click', () => {
    const panel = openPanel(windowId); // Wywołanie następuje synchronicznie w geście kliknięcia.
    void activeTab().then((tab) => submitQuery(tab, 'popup')).then(() => panel).then(() => window.close());
  });
  return h('div', { class: 'today__actions' }, openButton, page,
    h('p', { class: 'today__shortcuts' }, h('kbd', {}, 'Alt+Shift+O'), ' panel · ', h('kbd', {}, 'Alt+Shift+Y'), ' ta strona'));
}

function tile(value: number | string, description: string, badge: HTMLElement): HTMLElement {
  return h('div', { class: 'tile' }, badge, h('span', { class: 'tile__value' }, String(value)), h('span', { class: 'tile__description' }, description));
}

function deadlineHtml(t: Deadline): HTMLElement {
  const k = when(t);
  return h('li', { class: `deadline${k === 'trwa' ? ' deadline--now' : k === 'minęło' ? ' deadline--passed' : ''}` },
    h('span', { class: 'deadline__hour num' }, t.allDay ? 'cały dzień' : hour(t.start)),
    h('span', { class: 'deadline__title truncate' }, t.summary || 'Wydarzenie bez tytułu'),
    h('span', { class: 'deadline__when' }, k));
}

function skeleton(): HTMLElement {
  return h('div', { class: 'skeleton', 'aria-hidden': 'true' }, h('span', {}), h('span', {}), h('span', {}));
}

async function loadDay(body: HTMLElement): Promise<void> {
  const now = new Date();
  const scope = dayRange(now);
  try {
    const [context, calendar, state] = await Promise.all([
      client.task<ContextSnapshot>('GET', '/api/context'),
      client.task<{ items: Deadline[] }>('GET', `/api/calendar?from=${encodeURIComponent(scope.start)}&to=${encodeURIComponent(scope.end)}&limit=${CALENDAR_LIMIT}`).catch(() => ({ items: [] as Deadline[] })),
      client.state().catch(() => null as SystemSnapshot | null),
    ]);
    const cal = (context.calendar ?? {}) as { now?: Deadline[]; next24h?: Deadline[] };
    const deadlines = deadlinesOfDay([cal.now ?? [], cal.next24h ?? [], calendar.items ?? []], now);
    const unread = (context.unread ?? {}) as { mail?: number; urgentMail?: unknown[] };
    const urgent = Array.isArray(unread.urgentMail) ? unread.urgentMail.length : 0;
    const agents = state?.activeAgents ?? 0;
    const remaining = deadlines.filter((t) => when(t, now) !== 'minęło').length;
    const sentence = deadlines.length === 0
      ? 'Dziś nie masz nic w kalendarzu.'
      : `Dziś ${deadlines.length} ${inflection(deadlines.length, 'termin', 'terminy', 'terminów')}${remaining < deadlines.length ? `, przed Tobą ${remaining}` : ''}.`;
    clear(body,
      h('p', { class: 'today__sentence' }, sentence),
      h('section', { 'aria-labelledby': 'calendar-title', class: 'today__section' },
        h('h2', { id: 'calendar-title' }, icon('calendar', true), 'Kalendarz'),
        deadlines.length ? h('ul', { class: 'deadlines' }, ...deadlines.slice(0, 6).map(deadlineHtml)) : h('p', { class: 'today__empty' }, 'Brak wydarzeń na dziś.')),
      h('div', { class: 'tiles' },
        tile(context.openDecisions, inflection(context.openDecisions, 'decyzja', 'decyzje', 'decyzji'), context.openDecisions > 0 ? badge('decision', 'Czeka') : badge('ok', 'Brak')),
        tile(context.pendingApprovals, 'do zatwierdzenia', context.pendingApprovals > 0 ? badge('warning', 'Czeka') : badge('ok', 'Brak')),
        tile(Number(unread.mail ?? 0), 'poczta nieprzeczytana', urgent > 0 ? badge('warning', `${urgent} ${inflection(urgent, 'pilna', 'pilne', 'pilnych')}`) : badge('', 'Poczta')),
        tile(agents, inflection(agents, 'agent w tle', 'agentów w tle', 'agentów w tle'), agents > 0 ? badge('too', 'W pracy') : badge('', 'Bez zadań'))),
      h('p', { class: 'today__footer' }, `Stan z ${hour(context.generatedAt)} · ${coreHost()}`));
  } catch (e) {
    clear(body, e instanceof CoreError && !e.offline
      ? message('error', 'Rdzeń odrzucił żądanie', `${e.message} (${e.code})`)
      : message('error', 'Brak połączenia z serwerem', `Nie można pobrać dzisiejszego dnia z ${coreHost()}.`));
  }
}

async function start(): Promise<void> {
  applyTheme(await loadTheme());
  windowId = (await chrome.windows.getCurrent().catch(() => undefined))?.id;
  const t = await loadIdentity();
  if (!t) {
    clear(root, head(),
      h('div', { class: 'today__body' }, message('info', 'Nie jesteś zalogowany', 'Zaloguj się w panelu bocznym kodem jednorazowym, aby zobaczyć kalendarz, decyzje i pocztę z dzisiejszego dnia.')),
      actions(false));
    return;
  }
  setIdentity(client, t);
  const body = h('div', { class: 'today__body', 'aria-live': 'polite' }, skeleton());
  clear(root, head(), body, actions(true));
  await loadDay(body);
}

void start();

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
