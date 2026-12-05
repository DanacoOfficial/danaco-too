// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Okienko akcji „Dziś”: data i powitanie, terminy dnia, liczby z rdzenia (decyzje, zatwierdzenia, poczta, agenci)
// i dwa przejścia: rozmowa w panelu oraz „zapytaj o tę stronę” (odczyt karty dzięki activeTab z kliknięcia ikony).
import type { ContextSnapshot, SystemSnapshot } from '@danaco-too/contract';
import { h, icon, message, badge, clear } from './lib/dom.ts';
import { dataWords, hour, when, inflection, greeting, deadlinesOfDay, dayRange, type Deadline } from './lib/today.ts';
import { activeTab, openPanel, loadTheme, applyTheme } from './lib/browser.ts';
import { CoreError, setIdentity, createClient, loadIdentity } from './lib/session.ts';
import { coreHost } from './lib/environment.ts';
import { submitQuery } from './lib/task.ts';

const client = createClient();
const root = document.getElementById('aplikacja')!;
let windowId: number | undefined;

function head(): HTMLElement {
  const now = new Date();
  return h('header', { class: 'dzis__glowa' },
    h('div', { class: 'dzis__znak' }, h('img', { src: 'appearance/symbol.svg', alt: '', width: '28', height: '28' }), h('span', {}, 'Danaco Too')),
    h('p', { class: 'nadtytul' }, `${greeting(now)} · dziś`),
    h('h1', { class: 'dzis__data' }, dataWords(now)));
}

function actions(loggedIn: boolean): HTMLElement {
  const isOpen = h('button', { class: 'btn btn--glowny btn--pelny', type: 'button', id: 'otworz-rozmowe' }, icon('rozmowa', true), loggedIn ? 'Otwórz rozmowę' : 'Zaloguj się w panelu');
  isOpen.addEventListener('click', () => { void openPanel(windowId).then(() => window.close()); });
  if (!loggedIn) return h('div', { class: 'dzis__akcje' }, isOpen);
  const page = h('button', { class: 'btn btn--wtorny btn--pelny', type: 'button', id: 'zapytaj-strone' }, icon('przegladarka', true), 'Zapytaj o tę stronę');
  page.addEventListener('click', () => {
    const panel = openPanel(windowId); // synchronicznie w geście kliknięcia
    void activeTab().then((tab) => submitQuery(tab, 'okienko')).then(() => panel).then(() => window.close());
  });
  return h('div', { class: 'dzis__akcje' }, isOpen, page,
    h('p', { class: 'dzis__skroty' }, h('kbd', {}, 'Alt+Shift+O'), ' panel · ', h('kbd', {}, 'Alt+Shift+Y'), ' ta strona'));
}

function tile(value: number | string, description: string, badge: HTMLElement): HTMLElement {
  return h('div', { class: 'kafel' }, badge, h('span', { class: 'kafel__wartosc' }, String(value)), h('span', { class: 'kafel__opis' }, description));
}

function deadlineHtml(t: Deadline): HTMLElement {
  const k = when(t);
  return h('li', { class: `termin${k === 'trwa' ? ' termin--teraz' : k === 'minęło' ? ' termin--minelo' : ''}` },
    h('span', { class: 'termin__godz num' }, t.allDay ? 'cały dzień' : hour(t.start)),
    h('span', { class: 'termin__tytul ucinaj' }, t.summary || 'Wydarzenie bez tytułu'),
    h('span', { class: 'termin__kiedy' }, k));
}

function skeleton(): HTMLElement {
  return h('div', { class: 'szkielet', 'aria-hidden': 'true' }, h('span', {}), h('span', {}), h('span', {}));
}

async function loadDay(body: HTMLElement): Promise<void> {
  const now = new Date();
  const scope = dayRange(now);
  try {
    const [context, calendar, state] = await Promise.all([
      client.task<ContextSnapshot>('GET', '/api/context'),
      client.task<{ items: Deadline[] }>('GET', `/api/calendar?from=${encodeURIComponent(scope.start)}&to=${encodeURIComponent(scope.end)}&limit=20`).catch(() => ({ items: [] as Deadline[] })),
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
      h('p', { class: 'dzis__zdanie' }, sentence),
      h('section', { 'aria-labelledby': 'kal-tytul', class: 'dzis__sekcja' },
        h('h2', { id: 'kal-tytul' }, icon('kalendarz', true), 'Kalendarz'),
        deadlines.length ? h('ul', { class: 'terminy' }, ...deadlines.slice(0, 6).map(deadlineHtml)) : h('p', { class: 'dzis__pusto' }, 'Brak wydarzeń na dziś.')),
      h('div', { class: 'kafle' },
        tile(context.openDecisions, inflection(context.openDecisions, 'decyzja', 'decyzje', 'decyzji'), context.openDecisions > 0 ? badge('decyzja', 'Czeka') : badge('ok', 'Brak')),
        tile(context.pendingApprovals, 'do zatwierdzenia', context.pendingApprovals > 0 ? badge('uwaga', 'Czeka') : badge('ok', 'Brak')),
        tile(Number(unread.mail ?? 0), 'poczta nieprzeczytana', urgent > 0 ? badge('uwaga', `${urgent} ${inflection(urgent, 'pilna', 'pilne', 'pilnych')}`) : badge('', 'Poczta')),
        tile(agents, inflection(agents, 'agent w tle', 'agentów w tle', 'agentów w tle'), agents > 0 ? badge('too', 'W pracy') : badge('', 'Bez zadań'))),
      h('p', { class: 'dzis__stopka' }, `Stan z ${hour(context.generatedAt)} · ${coreHost()}`));
  } catch (e) {
    clear(body, e instanceof CoreError && !e.offline
      ? message('blad', 'Rdzeń odrzucił żądanie', `${e.message} (${e.code})`)
      : message('blad', 'Brak połączenia z serwerem', `Nie można pobrać dzisiejszego dnia z ${coreHost()}.`));
  }
}

async function start(): Promise<void> {
  applyTheme(await loadTheme());
  windowId = (await chrome.windows.getCurrent().catch(() => undefined))?.id;
  const t = await loadIdentity();
  if (!t) {
    clear(root, head(),
      h('div', { class: 'dzis__cialo' }, message('info', 'Nie jesteś zalogowany', 'Zaloguj się w panelu bocznym kodem jednorazowym, aby zobaczyć kalendarz, decyzje i pocztę z dzisiejszego dnia.')),
      actions(false));
    return;
  }
  setIdentity(client, t);
  const body = h('div', { class: 'dzis__cialo', 'aria-live': 'polite' }, skeleton());
  clear(root, head(), body, actions(true));
  await loadDay(body);
}

void start();
