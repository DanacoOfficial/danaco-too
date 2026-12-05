// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-decisions.ts
// Responsibility:   Implements screen-decisions.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Decyzje i agenci (makieta too-07): karty decyzji oczekujących/rozstrzygniętych, zlecenia agentów w tle. Rozstrzygnięcie zapada w sesji. Teksty: TEKST.decyzje.
import type { DecisionInfo, DecisionShown, OrderInfo } from '@danaco-too/contract';
import { t, TEXT } from '../text/pl.ts';
import { shortDate, escapeHtml, icon, badge, emptyState, skeletonState, usd, type BadgeKind } from './html.ts';
import { errorMessageFrom, titleFromError } from './text-html.ts';
import { listAppearance } from './motion.ts';
import { generationCounter } from './screen-messages.ts';
import type { App } from './types.ts';

type Tab = 'pending' | 'resolved' | 'agents';

const T = TEXT.decisions;
const ORDER_STATES: Record<string, { text: string; kind: BadgeKind }> = {
  running: { text: T.orderStates.running, kind: 'too' },
  queued: { text: T.orderStates.queued, kind: '' },
  awaiting_decision: { text: T.orderStates.awaiting_decision, kind: 'decision' },
  completed: { text: T.orderStates.completed, kind: 'ok' },
  failed: { text: T.orderStates.failed, kind: 'error' },
  cancelled: { text: T.orderStates.cancelled, kind: '' },
};

function decisionCard(d: DecisionInfo, wasShown?: DecisionShown): string {
  const pending = d.state === 'pending';
  const meta = [d.account, d.place, d.pointNr ? t(T.point, { n: d.pointNr }) : ''].filter(Boolean).join(' · ');
  return `<article class="too-decision${d.irreversible ? ' app-critical' : ''}" data-decision="${escapeHtml(d.id)}">
    <div class="too-decision__head"><div style="flex:1"><div class="too-eyebrow" style="color:${d.irreversible ? 'var(--too-error)' : 'var(--too-decision-text)'}">${escapeHtml(d.irreversible ? T.critical : T.decision)}</div>
      <div class="too-decision__title">${escapeHtml(d.title)}</div></div>
      ${pending ? badge('decision', T.pendingStatus, true) : d.state === 'withdrawn' ? badge('', T.withdrawn, true) : badge('ok', T.resolvedStatus, true)}</div>
    <p class="too-decision__description">${escapeHtml(d.summary)}</p>
    <div class="app-meta">${escapeHtml(meta)}${meta ? ' · ' : ''}${escapeHtml(shortDate(d.firstSeenAt))}</div>
    ${d.irreversible ? `<div class="app-fingerprint">${icon('padlock')}${escapeHtml(T.irreversibleDescription)}</div>` : ''}
    ${pending ? `<div class="too-decision__actions"><button class="too-btn too-btn--decision too-btn--small" type="button" data-show="${escapeHtml(d.id)}">${icon('decision', true)}${escapeHtml(T.howToResolve)}</button></div>` : ''}
    ${wasShown ? `<div class="too-message" role="status" style="margin-top:12px">${icon('info')}<div style="flex:1;min-width:0"><div class="too-message__title">${escapeHtml(T.inSessionTitle)}</div>
      <div class="too-message__description">${escapeHtml(wasShown.place ? t(T.inSessionDescription, { slot: wasShown.place }) : T.inSessionDescriptionNoPlace)}</div>
      <code class="too-mono app-command" id="command-${escapeHtml(d.id)}">${escapeHtml(wasShown.instruction)}</code>
      <button class="too-btn too-btn--secondary too-btn--small" type="button" data-copy="command-${escapeHtml(d.id)}" style="margin-top:8px">${icon('copy', true)}${escapeHtml(T.copy)}</button></div></div>` : ''}
  </article>`;
}

function orderCard(z: OrderInfo): string {
  const state = ORDER_STATES[z.state] ?? { text: z.state, kind: '' as BadgeKind };
  const working = z.state === 'running';
  return `<article class="app-agent${working ? ' app-agent--working' : ''}"><div class="app-agent__head">
      <span class="too-icon-background ${working ? 'too-icon-background--too' : z.state === 'awaiting_decision' ? 'too-icon-background--decision' : ''}">${icon('agent')}</span>
      <div style="flex:1;min-width:0"><div class="too-list__title app-truncate">${escapeHtml(z.title || z.id)}</div><div class="too-list__description">${escapeHtml(z.role || '–')}</div></div>
      ${badge(state.kind, state.text)}</div>
    ${typeof z.costUsd === 'number' ? `<span class="too-num app-meta">${escapeHtml(t(T.cost, { amount: usd(z.costUsd) }))}</span>` : ''}</article>`;
}

export function mountDecisions(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-screen-head"><h2>${escapeHtml(T.title)}</h2><div class="too-screen-head__end">
      <button class="too-btn too-btn--quiet too-btn--small" type="button" data-action="refresh" aria-label="${escapeHtml(T.refreshAria)}" title="${escapeHtml(T.refreshAria)}">${escapeHtml(TEXT.general.refresh)}</button></div></div>
    <div class="app-content">
      <div class="too-tabs" role="tablist" aria-label="${escapeHtml(T.tabsAria)}">
        <button role="tab" id="tab-pending" aria-selected="true" aria-pressed="true" data-tab="pending">${escapeHtml(T.pending)}</button>
        <button role="tab" id="tab-resolved" aria-selected="false" aria-pressed="false" data-tab="resolved" tabindex="-1">${escapeHtml(T.resolved)}</button>
        <button role="tab" id="tab-agents" aria-selected="false" aria-pressed="false" data-tab="agents" tabindex="-1">${escapeHtml(T.agents)}</button></div>
      <div id="panel" role="tabpanel" aria-live="polite" aria-busy="true" class="app-stack"></div></div>`;
  const panel = root.querySelector<HTMLElement>('#panel')!;
  let tab: Tab = 'pending';
  let decisions: DecisionInfo[] = [];
  let orders: OrderInfo[] = [];
  const shown = new Map<string, DecisionShown>();
  let active = true;
  let firstLoading = true;
  const generation = generationCounter();

  function render(): void {
    if (!active) return;
    if (tab === 'agents') {
      panel.innerHTML = orders.length === 0
        ? emptyState('agent', T.emptyAgents.title, T.emptyAgents.description)
        : orders.map(orderCard).join('');
      return;
    }
    const list = decisions.filter((d) => (tab === 'pending' ? d.state === 'pending' : d.state !== 'pending'));
    const empty = tab === 'pending' ? T.emptyPending : T.emptyResolved;
    panel.innerHTML = list.length === 0
      ? emptyState('decision', empty.title, empty.description)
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
      if (!active || !generation.current(g)) return; // Starsza odpowiedź nie nadpisuje nowszej.
      decisions = d.items;
      orders = z.items;
      firstLoading = false;
      render();
      listAppearance(panel);
    } catch (error) {
      if (!active || !generation.current(g)) return;
      panel.innerHTML = errorMessageFrom(error, T.error, 'refresh');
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
    const show = target.closest<HTMLElement>('[data-show]');
    if (show) {
      const id = show.dataset['show']!;
      void app.client.showInSession(id).then((w) => { shown.set(id, w); render(); })
        .catch((e) => app.toast(titleFromError(e, T.commandsError), 'error'));
      return;
    }
    const copy = target.closest<HTMLElement>('[data-copy]');
    if (copy) {
      const text = document.getElementById(copy.dataset['copy']!)?.textContent ?? '';
      void navigator.clipboard?.writeText(text).then(() => app.toast(T.copied), () => app.toast(T.copyError, 'error'));
      return;
    }
    if (target.closest('[data-action=refresh]')) void load(true);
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

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
