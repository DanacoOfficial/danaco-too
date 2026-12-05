// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Kontekst (makieta too-05): zdanie podsumowania w ramce Zorzy, kafle ze stanem tekstem, „Najbliżej”, agenci. API: GET /api/context, /api/cost, /api/work-orders, /api/status.
import type { ContextSnapshot, OrderInfo, UsageSummary } from '@danaco-too/contract';
import { errorDescription } from '../text/errors.ts';
import { t, TEXT } from '../text/pl.ts';
import { esc, hour, icon, errorMessage, badge, skeletonState, usd } from './html.ts';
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

/** Jedno zdanie podsumowania stanu (bez danych z treści wiadomości). */
export function contextSentence(context: ContextSnapshot, activeAgents: number, version: string): string {
  const n = unread(context);
  const parts: string[] = [version ? t(T.serverRunningVersion, { version }) : T.serverRunning];
  parts.push(activeAgents === 0 ? T.agentow0 : activeAgents === 1 ? T.agentow1 : t(T.agentsN, { n: activeAgents }));
  if (context.openDecisions > 0) parts.push(t(T.decisionsToMake, { n: context.openDecisions }));
  if (context.pendingApprovals > 0) parts.push(t(T.tasksToApprove, { n: context.pendingApprovals }));
  if (n.urgentMail.length > 0) parts.push(t(T.urgentMessages, { n: n.urgentMail.length }));
  return parts.join(' ');
}

function tile(badge: string, value: string, description: string, addon = ''): string {
  return `<div class="too-kafel">${badge}<span class="too-kafel__wartosc">${esc(value)}</span><span class="too-kafel__opis">${esc(description)}</span>${addon}</div>`;
}

function deadlineHtml(deadline: Deadline): string {
  const start = new Date(deadline.start);
  const now = Date.now();
  const difference = Math.round((start.getTime() - now) / 60_000);
  const when = difference <= 0 ? T.ongoing : difference < 60 ? t(T.inMinutes, { n: difference }) : difference < 1440 ? t(T.inHours, { n: Math.round(difference / 60) }) : T.tomorrow;
  return `<div class="app-termin">${icon('kalendarz', true)}<b class="too-num">${esc(deadline.allDay ? T.wholeDay : hour(deadline.start))}</b> ${esc(deadline.summary)}<span>${esc(when)}</span></div>`;
}

export function mountContext(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.title)}</h2><div class="too-ekran-glowa__koniec"><span id="plak-zywo"></span></div></div>
    <div class="app-tresc" id="zawartosc" aria-live="polite" aria-busy="true">${skeletonState()}</div>`;
  const content = root.querySelector<HTMLElement>('#zawartosc')!;
  const badgeLive = root.querySelector<HTMLElement>('#plak-zywo')!;
  let active = true;
  let context: ContextSnapshot | null = null;
  let cost: UsageSummary | null = null;
  let orders: OrderInfo[] = [];
  let error: string | null = null;

  function renderLive(): void {
    badgeLive.innerHTML = app.connection === 'ok' ? badge('too', T.live) : badge('blad', T.disconnected);
  }

  function render(): void {
    if (!active) return;
    renderLive();
    const warning = error
      ? `<div class="too-komunikat too-komunikat--blad" role="alert">${icon('chmura-wyl')}<div><div class="too-komunikat__tytul">${esc(error)}</div><div class="too-komunikat__opis">${esc(context ? T.lastState : T.error.description)}</div><button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="odswiez" style="margin-top:10px">${esc(TEXT.general.tryAgain)}</button></div></div>`
      : '';
    if (!context) { content.innerHTML = warning || skeletonState(); content.setAttribute('aria-busy', String(!error)); return; }
    const m = app.snapshot;
    const n = unread(context);
    const working = orders.filter((z) => z.state === 'running');
    const agents = m?.activeAgents ?? working.length;
    const upcoming = deadlines(context);
    content.innerHTML = `${warning}
      <div class="app-kontekst">
        <div class="app-stos">
          <div class="app-zdanie"><h3>${icon('gwiazdka', true)}${esc(T.header)}</h3><p>${esc(contextSentence(context, agents, app.coreVersion))}</p>
            <div class="app-zdanie__stopka">${esc(t(T.footer, { hour: hour(context.generatedAt) }))}<button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" style="margin-left:auto">${esc(TEXT.general.refresh)}</button></div></div>
          <div class="too-kafle app-kafle too-sekwencja">
            ${tile(context.openDecisions > 0 ? badge('decyzja', T.badgeToDecide) : badge('ok', T.badgeNone), String(context.openDecisions), T.tileDecisions)}
            ${tile(context.pendingApprovals > 0 ? badge('uwaga', T.badgeWaiting) : badge('ok', T.badgeNone), String(context.pendingApprovals), T.tileApprovals)}
            ${tile(agents > 0 ? badge('too', T.badgeWorking) : badge('', T.badgeNoTasks), String(agents), T.tileAgents)}
            ${tile(n.urgentMail.length > 0 ? badge('uwaga', t(T.badgeUrgent, { n: n.urgentMail.length })) : badge('', T.badgeMail), String(n.mail), T.tileMail)}
            ${tile(badge('', T.badgePhone), String(n.phone), T.tilePhone)}
            ${tile(badge('akcent', T.badgeDay), cost ? usd(cost.costUsd) : TEXT.general.noData, t(T.tileCost, { n: cost?.calls ?? 0 }))}
          </div>
          <div class="too-nadtytul">${esc(T.nearest)}</div>
          ${upcoming.length === 0 ? `<div class="app-meta">${esc(T.noEvents)}</div>` : upcoming.map(deadlineHtml).join('')}
        </div>
        <div class="app-stos">
          <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:8px">${esc(T.agents)}</div>
            ${working.length === 0 ? `<div class="too-lista__opis">${esc(T.agentow0)}</div>` : `<div class="too-lista">${working.map((z) => `<div class="too-lista__poz"><span class="too-ikona-tlo too-ikona-tlo--too" style="width:30px;height:30px">${icon('agent', true)}</span><div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(z.title || z.id)}</div><div class="too-lista__opis">${esc(z.role || '')}</div></div>${typeof z.costUsd === 'number' ? `<b class="too-num" style="font-size:13px">${esc(usd(z.costUsd))}</b>` : ''}</div>`).join('')}</div>`}</div>
          <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:8px">${esc(T.urgent)}</div>
            ${n.urgentMail.length === 0 ? `<div class="too-lista__opis">${esc(T.noUrgent)}</div>` : `<div class="too-lista">${n.urgentMail.map((u) => `<div class="too-lista__poz">${icon('wiadomosc', true)}<span class="too-lista__tytul app-ucinaj">${esc(u.from ?? T.unknownSender)}</span><div class="too-lista__koniec">${badge('uwaga', T.urgent)}</div></div>`).join('')}</div>`}</div>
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

  root.addEventListener('click', (z) => { if ((z.target as HTMLElement).closest('[data-akcja=odswiez]')) void load(); });
  const listEnvelopes = app.listen((k) => { if (['decisions.pending', 'queue.changed', 'notify.created', 'agents.state'].includes(k.type)) void load(); });
  const listChanges = app.onChange(() => { renderLive(); });
  const clock = window.setInterval(() => void load(), 30_000);
  void load();
  return () => { active = false; listEnvelopes(); listChanges(); clearInterval(clock); };
}
