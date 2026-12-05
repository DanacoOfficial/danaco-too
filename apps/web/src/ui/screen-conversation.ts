// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-conversation.ts
// Responsibility:   Implements screen-conversation.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Ekran rozmowy (makieta too-02 A): wątek, odpowiedź strumieniowana z kursorem laguny, pole wiadomości ze szkła, panel „Teraz”.
import type { OrderInfo } from '@danaco-too/contract';
import type { Bubble } from '../core/conversation.ts';
import { escapeHtml, icon, badge, shortDate } from './html.ts';
import { appearance, cardAppearance, signalError } from './motion.ts';
import type { App } from './types.ts';
import { numeral, t, TEXT } from '../text/pl.ts';

const T = TEXT.conversation;
const HINTS = T.hints;

const answerContent = (d: Bubble): string => d.text || (d.state === 'failed' ? '' : '…');

/** To jest najmniejszy zestaw operacji na węźle dymka i kontenerze wątku (prawdziwy DOM albo mock w testach). */
export interface BubbleNode {
  replaceWith(next: BubbleNode): void;
  querySelector(selector: string): { textContent: string | null } | null;
}
export interface ThreadContainer {
  append(...nodes: BubbleNode[]): void;
  replaceChildren(...nodes: BubbleNode[]): void;
  setAttribute(name: string, value: string): void;
}
/** To jest stan synchronizacji wątku: węzły dymków po identyfikatorze, kolejność i znacznik stanu pustego. */
export interface ThreadState {
  entries: Map<string, { node: BubbleNode; html: string; skeleton: string }>;
  order: string[];
  empty: boolean;
}
export const newThreadState = (): ThreadState => ({ entries: new Map(), order: [], empty: false });

/**
 * Aktualizuje region `role=log` bez przebudowy całości: zmieniony dymek dostaje nową treść (odpowiedź w toku — sam
 * `textContent`) albo jest podmieniany, nowe dymki są dopisywane przez `append`. Dzięki temu czytnik ekranu nie
 * odczytuje wątku od początku, a zaznaczenie tekstu i pozycja przewinięcia w pozostałych dymkach zostają.
 * Zwraca węzły dopisane w tym wywołaniu (do animacji wejścia). Trwająca odpowiedź ustawia `aria-busy=true`.
 */
export function syncBubbles(wat: ThreadContainer, bubbles: Bubble[], state: ThreadState, create: (html: string) => BubbleNode, emptyHtml: string): BubbleNode[] {
  const last = bubbles[bubbles.length - 1];
  wat.setAttribute('aria-busy', String(last?.role === 'assistant' && last.state === 'stream'));
  if (bubbles.length === 0) {
    if (!state.empty) wat.replaceChildren(create(emptyHtml));
    state.entries.clear();
    state.order = [];
    state.empty = true;
    return [];
  }
  const ids = bubbles.map((d) => d.id);
  const prefix = !state.empty && state.order.length <= ids.length && state.order.every((id, i) => id === ids[i]);
  if (!prefix) { wat.replaceChildren(); state.entries.clear(); state.order = []; }
  state.empty = false;
  const fresh: BubbleNode[] = [];
  for (const d of bubbles) {
    const html = bubbleHtml(d);
    const skeleton = d.role === 'assistant' ? bubbleHtml({ ...d, text: '' }) : html;
    const entry = state.entries.get(d.id);
    if (!entry) {
      const node = create(html);
      wat.append(node);
      state.entries.set(d.id, { node, html, skeleton });
      fresh.push(node);
    } else if (entry.html !== html) {
      const slot = d.role === 'assistant' && entry.skeleton === skeleton ? entry.node.querySelector('.app-answer-text') : null;
      if (slot) {
        slot.textContent = answerContent(d);
      } else {
        const node = create(html);
        entry.node.replaceWith(node);
        entry.node = node;
      }
      entry.html = html;
      entry.skeleton = skeleton;
    }
  }
  state.order = ids;
  return fresh;
}

function createNode(html: string): BubbleNode {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild as unknown as BubbleNode;
}

function bubbleHtml(d: Bubble): string {
  if (d.role === 'user') {
    let status = '';
    if (d.state === 'sending') status = `<span>${escapeHtml(T.sending)}</span>`;
    if (d.state === 'error') status = `<span>${escapeHtml(T.unsent)}</span><button type="button" class="too-btn too-btn--quiet too-btn--small app-retry" data-retry="${escapeHtml(d.id)}">${escapeHtml(T.sendAgain)}</button>`;
    return `<div class="too-message too-message--user" data-bubble="${escapeHtml(d.id)}"><div class="too-message__bubble">${escapeHtml(d.text)}<div class="too-message__meta">${escapeHtml(d.time)}${status}</div></div></div>`;
  }
  const ongoing = d.state === 'stream';
  let attention = '';
  if (d.state === 'interrupted') attention = `<span>${escapeHtml(T.interrupted)}</span>`;
  if (d.state === 'failed') attention = `<span class="app-error-text">${icon('warning', true)} ${escapeHtml(T.interruptedByError)}</span>`;
  const content = answerContent(d);
  return `<div class="too-message too-message--assistant" data-bubble="${escapeHtml(d.id)}"><span class="too-avatar"><img src="/logo/too-symbol.svg" alt=""></span><div class="too-message__bubble"><span class="app-answer-text${ongoing ? ' too-cursor' : ''}">${escapeHtml(content)}</span><div class="too-message__meta"><span>${escapeHtml(ongoing ? T.typing : d.time)}</span>${attention}</div></div></div>`;
}

export function mountConversation(app: App, root: HTMLElement): () => void {
  const last = app.recentConversations.find((r) => r.conversationId === app.conversation.conversationId);
  root.innerHTML = `
    <section class="app-conversation" aria-label="${escapeHtml(T.aria)}">
      <div class="app-conversation__head"><div><h2 id="title-conversations">${escapeHtml(last?.title || T.newConversation)}</h2><p id="description-conversations"></p></div>
        <div class="app-conversation__actions"><button class="too-btn too-btn--quiet too-btn--icon too-btn--small" type="button" data-action="new" aria-label="${escapeHtml(T.newConversation)}" title="${escapeHtml(T.newConversation)}">${icon('plus', true)}</button></div></div>
      <div id="warning"></div>
      <div class="app-thread too-thread" role="log" aria-live="polite" aria-label="${escapeHtml(T.aria)}" id="wat" tabindex="0"></div>
      <div class="app-composer">
        <div class="app-hints">${HINTS.map((p) => `<button class="too-chip" type="button" data-hint="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}</div>
        <form class="too-composer" id="form" autocomplete="off">
          <input id="field" aria-label="${escapeHtml(T.fieldAria)}" placeholder="${escapeHtml(T.fieldHint)}" autocomplete="off" enterkeyhint="send">
          <button class="too-microphone" type="submit" aria-label="${escapeHtml(T.send)}" id="send">${icon('send')}</button>
        </form>
      </div>
    </section>`;
  const wat = root.querySelector<HTMLElement>('#wat')!;
  const field = root.querySelector<HTMLInputElement>('#field')!;
  const form = root.querySelector<HTMLFormElement>('#form')!;
  const warning = root.querySelector<HTMLElement>('#warning')!;
  const description = root.querySelector<HTMLElement>('#description-conversations')!;
  const title = root.querySelector<HTMLElement>('#title-conversations')!;

  function renderState(): void {
    warning.innerHTML = app.connection === 'offline'
      ? `<div class="app-warning"><div class="too-message too-message--error" role="alert">${icon('cloud-off')}<div><div class="too-message__title">${escapeHtml(T.offline.title)}</div><div class="too-message__description">${escapeHtml(T.offline.description)}</div></div></div></div>`
      : '';
    const current = app.recentConversations.find((r) => r.conversationId === app.conversation.conversationId);
    title.textContent = current?.title || (app.conversation.conversationId ? T.titleDefault : T.newConversation);
    const count = app.conversation.bubbles.length;
    description.textContent = count === 0 ? T.descriptionEmpty : `${numeral(count, T.counter)}${current ? ` · ${shortDate(current.updatedAt)}` : ''}`;
  }

  const threadState = newThreadState();
  const EMPTY = `<div class="app-empty">${icon('conversation')}<h3>${escapeHtml(T.emptyTitle)}</h3><p>${escapeHtml(T.emptyDescription)}</p></div>`;

  function renderBubbles(): void {
    const at = wat.scrollHeight - wat.scrollTop - wat.clientHeight < 80;
    const bubbles = app.conversation.bubbles;
    const earlier = rendered;
    rendered = bubbles.length;
    const fresh = syncBubbles(wat as unknown as ThreadContainer, bubbles, threadState, createNode, EMPTY);
    if (at || bubbles.length <= 1) wat.scrollTop = wat.scrollHeight;
    // Tylko nowe dymki dostają ruch (kolejne fragmenty strumienia odświeżają treść bez animacji).
    if (earlier >= 0 && bubbles.length > earlier) fresh.slice(-(bubbles.length - earlier)).forEach((el, i) => appearance(el as unknown as Element, i));
    renderState();
  }

  let rendered = -1; // Pierwszy rysunek ekranu: bez animacji dymków (ruch daje wejście ekranu).
  renderBubbles();
  const listEnvelopes = app.listen((k) => {
    if (k.type === 'chat.chunk' || k.type === 'chat.end' || k.type === 'ui.conversation') renderBubbles();
  });
  const listChanges = app.onChange(renderState);

  form.addEventListener('submit', (z) => {
    z.preventDefault();
    const text = field.value;
    if (!text.trim()) { signalError(field); field.focus(); return; }
    field.value = '';
    void app.sendMessage(text);
    field.focus();
  });
  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const retry = target.closest<HTMLElement>('[data-retry]');
    if (retry) { void app.retryMessage(retry.dataset['retry']!); return; }
    const hint = target.closest<HTMLElement>('[data-hint]');
    if (hint) { field.value = hint.dataset['hint']!; field.focus(); return; }
    if (target.closest('[data-action=new]')) { app.newConversation(); field.focus(); }
  });
  field.focus();
  return () => { listEnvelopes(); listChanges(); };
}

/** Funkcja montuje panel „Teraz” po prawej (makieta too-02, kom-panel): agenci, rdzeń, karta decyzji. */
export function mountNowPanel(app: App, panel: HTMLElement): () => void {
  const P = TEXT.now;
  let orders: OrderInfo[] = [];
  let active = true;
  let hadDecision = false;
  function render(): void {
    if (!active) return;
    const m = app.snapshot;
    const working = orders.filter((z) => z.state === 'running' || z.state === 'awaiting_decision').slice(0, 4);
    const agents = working.length === 0
      ? `<div class="too-list__description" style="padding:8px 2px">${escapeHtml(P.noAgents)}</div>`
      : working.map((z) => `<div class="too-list__item"><span class="too-icon-background${z.state === 'running' ? ' too-icon-background--too' : ''}" style="width:30px;height:30px">${icon('agent', true)}</span><div style="flex:1;min-width:0"><div class="too-list__title app-truncate">${escapeHtml(z.title || z.id)}</div><div class="too-list__description">${escapeHtml(z.role || '')}</div></div>${z.state === 'awaiting_decision' ? badge('decision', P.waits) : badge('too', P.working)}</div>`).join('');
    const decision = m && m.pendingDecisions > 0
      ? `<div class="too-decision"><div class="too-eyebrow" style="color:var(--too-decision-text)">${escapeHtml(P.decision)}</div><div class="too-decision__title" style="margin:4px 0 10px">${escapeHtml(app.firstDecision?.title ?? t(P.pending, { n: m.pendingDecisions }))}</div><button class="too-btn too-btn--decision too-btn--small" type="button" data-action="decisions">${escapeHtml(P.openAction)}</button></div>`
      : '';
    panel.innerHTML = `
      <h3 class="app-panel__title">${icon('too', true)}${escapeHtml(P.title)}</h3>
      <div class="app-mini too-sequence"><div class="too-eyebrow">${escapeHtml(P.agents)}</div><div class="too-list">${agents}</div></div>
      <div class="app-mini"><div class="too-eyebrow" style="margin-bottom:6px">${escapeHtml(P.server)}</div><div class="too-list">
        <div class="too-list__item">${icon('server', true)}<span class="too-list__title">${escapeHtml(P.connection)}</span><div class="too-list__end">${app.connection === 'ok' ? badge('ok', P.active) : app.connection === 'connecting' ? badge('accent', P.connecting) : badge('error', P.disconnected)}</div></div>
        <div class="too-list__item"><span class="too-list__title">${escapeHtml(P.version)}</span><div class="too-list__end too-num">${escapeHtml(app.coreVersion || '–')}</div></div>
        <div class="too-list__item"><span class="too-list__title">${escapeHtml(P.conversations)}</span><div class="too-list__end too-num">${m ? m.conversations : '–'}</div></div></div></div>
      ${decision}`;
    panel.querySelector('[data-action=decisions]')?.addEventListener('click', () => app.go('decisions'));
    const tab = panel.querySelector('.too-decision');
    if (tab && !hadDecision) cardAppearance(tab); // Karta decyzji pojawia się sprężyście tylko przy pierwszym pokazaniu.
    hadDecision = tab !== null;
  }
  async function load(): Promise<void> {
    try { orders = (await app.client.orders()).items; } catch { orders = []; }
    render();
  }
  render();
  void load();
  const listChanges = app.onChange(render);
  const listEnvelopes = app.listen((k) => { if (k.type === 'agents.state' || k.type === 'decisions.pending') void load(); });
  return () => { active = false; listChanges(); listEnvelopes(); };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
