// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Decyzje i agenci (makieta too-07): karty decyzji oczekujących/rozstrzygniętych, zlecenia agentów w tle. Rozstrzygnięcie zapada w sesji. Teksty: TEKST.decyzje.
import type { DecisionInfo, DecisionShown, OrderInfo } from '@danaco-too/contract';
import { t, TEXT } from '../text/pl.ts';
import { shortDate, esc, icon, badge, emptyState, skeletonState, usd, type BadgeKind } from './html.ts';
import { errorMessageFrom, titleZError } from './text-html.ts';
import { listAppearance } from './motion.ts';
import { generationCounter } from './screen-messages.ts';
import type { App } from './types.ts';

type Tab = 'oczekujace' | 'rozstrzygniete' | 'agenci';

const T = TEXT.decisions;
const ORDER_STATES: Record<string, { text: string; kind: BadgeKind }> = {
  running: { text: T.orderStates.running, kind: 'too' },
  queued: { text: T.orderStates.queued, kind: '' },
  awaiting_decision: { text: T.orderStates.awaiting_decision, kind: 'decyzja' },
  completed: { text: T.orderStates.completed, kind: 'ok' },
  failed: { text: T.orderStates.failed, kind: 'blad' },
  cancelled: { text: T.orderStates.cancelled, kind: '' },
};

function decisionCard(d: DecisionInfo, wasShown?: DecisionShown): string {
  const pending = d.state === 'pending';
  const meta = [d.account, d.place, d.pointNr ? t(T.point, { n: d.pointNr }) : ''].filter(Boolean).join(' · ');
  return `<article class="too-decyzja${d.irreversible ? ' app-krytyczna' : ''}" data-decyzja="${esc(d.id)}">
    <div class="too-decyzja__glowa"><div style="flex:1"><div class="too-nadtytul" style="color:${d.irreversible ? 'var(--too-blad)' : 'var(--too-decyzja-tekst)'}">${esc(d.irreversible ? T.critical : T.decision)}</div>
      <div class="too-decyzja__tytul">${esc(d.title)}</div></div>
      ${pending ? badge('decyzja', T.pendingStatus, true) : d.state === 'withdrawn' ? badge('', T.withdrawn, true) : badge('ok', T.resolvedStatus, true)}</div>
    <p class="too-decyzja__opis">${esc(d.summary)}</p>
    <div class="app-meta">${esc(meta)}${meta ? ' · ' : ''}${esc(shortDate(d.firstSeenAt))}</div>
    ${d.irreversible ? `<div class="app-odcisk">${icon('klodka')}${esc(T.irreversibleDescription)}</div>` : ''}
    ${pending ? `<div class="too-decyzja__akcje"><button class="too-btn too-btn--decyzja too-btn--maly" type="button" data-pokaz="${esc(d.id)}">${icon('decyzja', true)}${esc(T.howToResolve)}</button></div>` : ''}
    ${wasShown ? `<div class="too-komunikat" role="status" style="margin-top:12px">${icon('info')}<div style="flex:1;min-width:0"><div class="too-komunikat__tytul">${esc(T.inSessionTitle)}</div>
      <div class="too-komunikat__opis">${esc(wasShown.place ? t(T.inSessionDescription, { slot: wasShown.place }) : T.inSessionDescriptionNoPlace)}</div>
      <code class="too-mono app-polecenie" id="polecenie-${esc(d.id)}">${esc(wasShown.instruction)}</code>
      <button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-kopiuj="polecenie-${esc(d.id)}" style="margin-top:8px">${icon('kopiuj', true)}${esc(T.copy)}</button></div></div>` : ''}
  </article>`;
}

function orderCard(z: OrderInfo): string {
  const state = ORDER_STATES[z.state] ?? { text: z.state, kind: '' as BadgeKind };
  const working = z.state === 'running';
  return `<article class="app-agent${working ? ' app-agent--pracuje' : ''}"><div class="app-agent__glowa">
      <span class="too-ikona-tlo ${working ? 'too-ikona-tlo--too' : z.state === 'awaiting_decision' ? 'too-ikona-tlo--decyzja' : ''}">${icon('agent')}</span>
      <div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(z.title || z.id)}</div><div class="too-lista__opis">${esc(z.role || '–')}</div></div>
      ${badge(state.kind, state.text)}</div>
    ${typeof z.costUsd === 'number' ? `<span class="too-num app-meta">${esc(t(T.cost, { amount: usd(z.costUsd) }))}</span>` : ''}</article>`;
}

export function mountDecisions(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.title)}</h2><div class="too-ekran-glowa__koniec">
      <button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" aria-label="${esc(T.refreshAria)}" title="${esc(T.refreshAria)}">${esc(TEXT.general.refresh)}</button></div></div>
    <div class="app-tresc">
      <div class="too-zakladki" role="tablist" aria-label="${esc(T.tabsAria)}">
        <button role="tab" id="tab-oczekujace" aria-selected="true" aria-pressed="true" data-tab="oczekujace">${esc(T.pending)}</button>
        <button role="tab" id="tab-rozstrzygniete" aria-selected="false" aria-pressed="false" data-tab="rozstrzygniete" tabindex="-1">${esc(T.resolved)}</button>
        <button role="tab" id="tab-agenci" aria-selected="false" aria-pressed="false" data-tab="agenci" tabindex="-1">${esc(T.agents)}</button></div>
      <div id="panel" role="tabpanel" aria-live="polite" aria-busy="true" class="app-stos"></div></div>`;
  const panel = root.querySelector<HTMLElement>('#panel')!;
  let tab: Tab = 'oczekujace';
  let decisions: DecisionInfo[] = [];
  let orders: OrderInfo[] = [];
  const shown = new Map<string, DecisionShown>();
  let active = true;
  let firstLoading = true;
  const generation = generationCounter();

  function render(): void {
    if (!active) return;
    if (tab === 'agenci') {
      panel.innerHTML = orders.length === 0
        ? emptyState('agent', T.emptyAgents.title, T.emptyAgents.description)
        : orders.map(orderCard).join('');
      return;
    }
    const list = decisions.filter((d) => (tab === 'oczekujace' ? d.state === 'pending' : d.state !== 'pending'));
    const empty = tab === 'oczekujace' ? T.emptyPending : T.emptyResolved;
    panel.innerHTML = list.length === 0
      ? emptyState('decyzja', empty.title, empty.description)
      : list.map((d) => decisionCard(d, shown.get(d.id))).join('');
  }

  async function load(refresh = false): Promise<void> {
    const g = generation.next();
    panel.setAttribute('aria-busy', 'true');
    // Szkielet tylko przy pierwszym ładowaniu — odświeżenie wywołane zdarzeniem (decisions.pending/agents.state) nie zastępuje
    // widocznej listy pustym szkieletem, tylko podmienia ją po cichu, gdy dojdą nowe dane.
    if (firstLoading) panel.innerHTML = skeletonState();
    try {
      const [d, z] = await Promise.all([refresh ? app.client.refreshDecisions() : app.client.decisions(), app.client.orders()]);
      if (!active || !generation.current(g)) return; // starsza odpowiedź nie nadpisuje nowszej
      decisions = d.items;
      orders = z.items;
      firstLoading = false;
      render();
      listAppearance(panel);
    } catch (error) {
      if (!active || !generation.current(g)) return;
      panel.innerHTML = errorMessageFrom(error, T.error, 'odswiez');
    } finally {
      if (generation.current(g)) panel.setAttribute('aria-busy', 'false');
    }
  }

  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const tabElement = target.closest<HTMLElement>('[data-tab]');
    if (tabElement) {
      tab = tabElement.dataset['tab'] as Tab;
      for (const t of root.querySelectorAll<HTMLElement>('[role=tab]')) {
        const selected = t === tabElement;
        t.setAttribute('aria-selected', String(selected));
        t.setAttribute('aria-pressed', String(selected));
        t.tabIndex = selected ? 0 : -1;
      }
      render();
      return;
    }
    const show = target.closest<HTMLElement>('[data-pokaz]');
    if (show) {
      const id = show.dataset['pokaz']!;
      void app.client.showInSession(id).then((w) => { shown.set(id, w); render(); })
        .catch((e) => app.toast(titleZError(e, T.commandsError), 'blad'));
      return;
    }
    const copy = target.closest<HTMLElement>('[data-kopiuj]');
    if (copy) {
      const text = document.getElementById(copy.dataset['kopiuj']!)?.textContent ?? '';
      void navigator.clipboard?.writeText(text).then(() => app.toast(T.copied), () => app.toast(T.copyError, 'blad'));
      return;
    }
    if (target.closest('[data-akcja=odswiez]')) void load(true);
  });
  root.addEventListener('keydown', (z) => {
    const t = z.target as HTMLElement;
    if (t.getAttribute('role') !== 'tab' || (z.key !== 'ArrowRight' && z.key !== 'ArrowLeft')) return;
    const tabs = [...root.querySelectorAll<HTMLElement>('[role=tab]')];
    const next = tabs[(tabs.indexOf(t) + (z.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]!;
    next.focus();
    next.click();
  });

  const list = app.listen((k) => {
    if (k.type === 'decisions.pending' || k.type === 'agents.state') void load();
  });
  void load();
  return () => { active = false; list(); };
}
