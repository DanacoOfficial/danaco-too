// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-context.ts
// Responsibility:   Implements screen-context.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Kontekst (makieta too-05): zdanie podsumowania w ramce Zorzy, kafle ze stanem tekstem, „Najbliżej”, agenci. API: GET /api/context, /api/cost, /api/work-orders, /api/status.
import type { ContextSnapshot, OrderInfo, UsageSummary } from '@danaco-too/contract';
import { errorDescription } from '../text/errors.ts';
import { t, TEXT } from '../text/pl.ts';
import { escapeHtml, hour, icon, errorMessage, badge, skeletonState, usd } from './html.ts';
import type { App } from './types.ts';

interface Deadline { uid?: string; start: string; end?: string; summary: string; allDay?: boolean }
interface Unread { mail: number; phone: number; urgentMail: { id: number; account?: string; from?: string }[] }

const T = TEXT.context;

export function deadlines(context: ContextSnapshot): Deadline[] {
  const cal = (context.calendar ?? {}) as { now?: Deadline[]; next24h?: Deadline[] };
  return [...(cal.now ?? []), ...(cal.next24h ?? [])];
}

export function unread(context: ContextSnapshot): Unread {
  const n = (context.unread ?? {}) as Partial<Unread>;
  return { mail: Number(n.mail ?? 0), phone: Number(n.phone ?? 0), urgentMail: Array.isArray(n.urgentMail) ? n.urgentMail : [] };
}

/** Funkcja zwraca jedno zdanie podsumowania stanu (bez danych z treści wiadomości). */
export function contextSentence(context: ContextSnapshot, activeAgents: number, version: string): string {
  const n = unread(context);
  const parts: string[] = [version ? t(T.serverRunningVersion, { version }) : T.serverRunning];
  parts.push(activeAgents === 0 ? T.agents0 : activeAgents === 1 ? T.agents1 : t(T.agentsN, { n: activeAgents }));
  if (context.openDecisions > 0) parts.push(t(T.decisionsToMake, { n: context.openDecisions }));
  if (context.pendingApprovals > 0) parts.push(t(T.tasksToApprove, { n: context.pendingApprovals }));
  if (n.urgentMail.length > 0) parts.push(t(T.urgentMessages, { n: n.urgentMail.length }));
  return parts.join(' ');
}

function tile(badge: string, value: string, description: string, addon = ''): string {
  return `<div class="too-tile">${badge}<span class="too-tile__value">${escapeHtml(value)}</span><span class="too-tile__description">${escapeHtml(description)}</span>${addon}</div>`;
}

function deadlineHtml(deadline: Deadline): string {
  const start = new Date(deadline.start);
  const now = Date.now();
  const difference = Math.round((start.getTime() - now) / 60_000);
  const when = difference <= 0 ? T.ongoing : difference < 60 ? t(T.inMinutes, { n: difference }) : difference < 1440 ? t(T.inHours, { n: Math.round(difference / 60) }) : T.tomorrow;
  return `<div class="app-deadline">${icon('calendar', true)}<b class="too-num">${escapeHtml(deadline.allDay ? T.wholeDay : hour(deadline.start))}</b> ${escapeHtml(deadline.summary)}<span>${escapeHtml(when)}</span></div>`;
}

export function mountContext(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-screen-head"><h2>${escapeHtml(T.title)}</h2><div class="too-screen-head__end"><span id="badge-live"></span></div></div>
    <div class="app-content" id="content" aria-live="polite" aria-busy="true">${skeletonState()}</div>`;
  const content = root.querySelector<HTMLElement>('#content')!;
  const badgeLive = root.querySelector<HTMLElement>('#badge-live')!;
  let active = true;
  let context: ContextSnapshot | null = null;
  let cost: UsageSummary | null = null;
  let orders: OrderInfo[] = [];
  let error: string | null = null;

  function renderLive(): void {
    badgeLive.innerHTML = app.connection === 'ok' ? badge('too', T.live) : badge('error', T.disconnected);
  }

  function render(): void {
    if (!active) return;
    renderLive();
    const warning = error
      ? `<div class="too-message too-message--error" role="alert">${icon('cloud-off')}<div><div class="too-message__title">${escapeHtml(error)}</div><div class="too-message__description">${escapeHtml(context ? T.lastState : T.error.description)}</div><button class="too-btn too-btn--secondary too-btn--small" type="button" data-action="refresh" style="margin-top:10px">${escapeHtml(TEXT.general.tryAgain)}</button></div></div>`
      : '';
    if (!context) { content.innerHTML = warning || skeletonState(); content.setAttribute('aria-busy', String(!error)); return; }
    const m = app.snapshot;
    const n = unread(context);
    const working = orders.filter((z) => z.state === 'running');
    const agents = m?.activeAgents ?? working.length;
    const upcoming = deadlines(context);
    content.innerHTML = `${warning}
      <div class="app-context">
        <div class="app-stack">
          <div class="app-sentence"><h3>${icon('star', true)}${escapeHtml(T.header)}</h3><p>${escapeHtml(contextSentence(context, agents, app.coreVersion))}</p>
            <div class="app-sentence__footer">${escapeHtml(t(T.footer, { hour: hour(context.generatedAt) }))}<button class="too-btn too-btn--quiet too-btn--small" type="button" data-action="refresh" style="margin-left:auto">${escapeHtml(TEXT.general.refresh)}</button></div></div>
          <div class="too-tiles app-tiles too-sequence">
            ${tile(context.openDecisions > 0 ? badge('decision', T.badgeToDecide) : badge('ok', T.badgeNone), String(context.openDecisions), T.tileDecisions)}
            ${tile(context.pendingApprovals > 0 ? badge('warning', T.badgeWaiting) : badge('ok', T.badgeNone), String(context.pendingApprovals), T.tileApprovals)}
            ${tile(agents > 0 ? badge('too', T.badgeWorking) : badge('', T.badgeNoTasks), String(agents), T.tileAgents)}
            ${tile(n.urgentMail.length > 0 ? badge('warning', t(T.badgeUrgent, { n: n.urgentMail.length })) : badge('', T.badgeMail), String(n.mail), T.tileMail)}
            ${tile(badge('', T.badgePhone), String(n.phone), T.tilePhone)}
            ${tile(badge('accent', T.badgeDay), cost ? usd(cost.costUsd) : TEXT.general.noData, t(T.tileCost, { n: cost?.calls ?? 0 }))}
          </div>
          <div class="too-eyebrow">${escapeHtml(T.nearest)}</div>
          ${upcoming.length === 0 ? `<div class="app-meta">${escapeHtml(T.noEvents)}</div>` : upcoming.map(deadlineHtml).join('')}
        </div>
        <div class="app-stack">
          <div class="too-card app-card-small"><div class="too-eyebrow" style="margin-bottom:8px">${escapeHtml(T.agents)}</div>
            ${working.length === 0 ? `<div class="too-list__description">${escapeHtml(T.agents0)}</div>` : `<div class="too-list">${working.map((z) => `<div class="too-list__item"><span class="too-icon-background too-icon-background--too" style="width:30px;height:30px">${icon('agent', true)}</span><div style="flex:1;min-width:0"><div class="too-list__title app-truncate">${escapeHtml(z.title || z.id)}</div><div class="too-list__description">${escapeHtml(z.role || '')}</div></div>${typeof z.costUsd === 'number' ? `<b class="too-num" style="font-size:13px">${escapeHtml(usd(z.costUsd))}</b>` : ''}</div>`).join('')}</div>`}</div>
          <div class="too-card app-card-small"><div class="too-eyebrow" style="margin-bottom:8px">${escapeHtml(T.urgent)}</div>
            ${n.urgentMail.length === 0 ? `<div class="too-list__description">${escapeHtml(T.noUrgent)}</div>` : `<div class="too-list">${n.urgentMail.map((u) => `<div class="too-list__item">${icon('message', true)}<span class="too-list__title app-truncate">${escapeHtml(u.from ?? T.unknownSender)}</span><div class="too-list__end">${badge('warning', T.urgent)}</div></div>`).join('')}</div>`}</div>
        </div>
      </div>`;
    content.setAttribute('aria-busy', 'false');
  }

  async function load(): Promise<void> {
    try {
      const [k, c, z] = await Promise.all([
        app.client.context(),
        app.client.cost(1).catch(() => null),
        app.client.orders().catch(() => ({ items: [] as OrderInfo[] })),
      ]);
      context = k; cost = c; orders = z.items; error = null;
    } catch (e) {
      error = errorDescription(e, T.error).title;
    }
    render();
  }

  root.addEventListener('click', (z) => { if ((z.target as HTMLElement).closest('[data-action=refresh]')) void load(); });
  const listEnvelopes = app.listen((k) => { if (['decisions.pending', 'queue.changed', 'notify.created', 'agents.state'].includes(k.type)) void load(); });
  const listChanges = app.onChange(() => { renderLive(); });
  const clock = window.setInterval(() => void load(), 30_000);
  void load();
  return () => { active = false; listEnvelopes(); listChanges(); clearInterval(clock); };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
