// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-messages.ts
// Responsibility:   Implements screen-messages.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Wiadomości (makieta too-06): poczta z poziomem autonomii, podsumowanie, projekt odpowiedzi i zatwierdzenie.
// API rdzenia: GET /api/mail, POST /api/mail/refresh, GET /api/mail/drafts, POST /api/mail/{id}/draft, POST /api/mail/{id}/summary,
// POST /api/queue/{id}/approve|odrzuc, GET /api/autonomy.
import type { AutonomyList, MailDraftInfo, MailMessageInfo, MailSummary } from '@danaco-too/contract';
import { CoreError } from '../core/client.ts';
import { t, TEXT } from '../text/pl.ts';
import { relativeTime, escapeHtml, icon, initials, badge, emptyState, skeletonState, type BadgeKind } from './html.ts';
import { detailsBlock, errorMessageFrom, titleFromError } from './text-html.ts';
import { listAppearance } from './motion.ts';
import type { App } from './types.ts';

type Label = '' | 'urgent' | 'important' | 'info';

const T = TEXT.messages;
const LABELS: { key: Label; name: string }[] = [
  { key: '', name: T.labels[''] }, { key: 'urgent', name: T.labels.urgent }, { key: 'important', name: T.labels.important }, { key: 'info', name: T.labels.info },
];
const LABEL_NAMES: Record<string, string> = T.labelNames;
const BADGE_KINDS: BadgeKind[] = ['', 'accent', 'too', 'too'];
const LEVELS = [0, 1, 2, 3].map((level) => ({ level, name: T.levels[level]!, description: T.levelsDescription[level]!, badge: BADGE_KINDS[level]! }));
const GRADIENTS = ['linear-gradient(135deg,#754DF7,#1F6FD1)', 'linear-gradient(135deg,#0B9483,#1F6FD1)', 'linear-gradient(135deg,#7B3FE0,#C03A8A)', '#3F4350'];

export function hasCommandInContent(m: MailMessageInfo): boolean {
  return m.reasons.some((r) => /injection|commands/i.test(r));
}

export function categoryLevel(autonomy: AutonomyList | null, category: string): number {
  if (!autonomy) return 1;
  const u = autonomy.items.find((x) => x.category === category);
  return u ? Math.min(u.level, u.lockedMaxLevel) : autonomy.defaultLevel;
}

/** Licznik generacji żądań: odpowiedź starsza niż ostatnio rozpoczęte żądanie jest odrzucana po `await`. */
export function generationCounter(): { next(): number; current(g: number): boolean } {
  let g = 0;
  return { next: () => ++g, current: (n) => n === g };
}

export type TaskResult = { result: 'ok' } | { result: 'conflict' } | { result: 'error'; error: unknown } | { result: 'skipped' };

/**
 * Zatwierdzenie lub odrzucenie zadania z kolejki: do końca żądania zadanie jest w `inProgress` (przyciski dostają disabled
 * i aria-busy przy każdym rysowaniu), drugie kliknięcie jest pomijane. E_CONFLICT (ktoś już rozstrzygnął) to nie błąd
 * dla użytkownika — wynik „konflikt” oznacza odświeżenie listy bez komunikatu o błędzie.
 */
export async function executeQueueTask(inProgress: Set<number>, job: number, task: () => Promise<unknown>, refresh: () => void): Promise<TaskResult> {
  if (inProgress.has(job)) return { result: 'skipped' };
  inProgress.add(job);
  refresh();
  try {
    await task();
    return { result: 'ok' };
  } catch (error) {
    return error instanceof CoreError && error.code === 'E_CONFLICT' ? { result: 'conflict' } : { result: 'error', error };
  } finally {
    inProgress.delete(job);
    refresh();
  }
}

function gradient(name: string): string {
  let h = 0;
  for (const z of name) h = (h * 31 + z.charCodeAt(0)) >>> 0;
  return GRADIENTS[h % GRADIENTS.length]!;
}

function badgeLevel(level: number): string {
  const p = LEVELS[Math.min(3, Math.max(0, level))]!;
  return badge(p.badge, t(T.badgeLevel, { n: p.level, description: p.description }));
}

function messageRow(m: MailMessageInfo, level: number, selected: boolean): string {
  const sender = m.senderName || m.sender;
  const data = hasCommandInContent(m);
  return `<button type="button" class="app-message${data ? ' app-message--data' : ''}" data-message="${m.id}"${selected ? ' aria-current="true"' : ''}>
    <span class="app-message__avatar" style="${data ? 'background:var(--too-error-background);color:var(--too-error)' : `background:${gradient(sender)}`}">${data ? icon('shield', true) : escapeHtml(initials(sender))}</span>
    <span class="app-message__content"><span class="app-message__sender"><span class="app-truncate">${escapeHtml(sender)}</span><span>${escapeHtml(relativeTime(m.receivedAt))}</span></span>
      <span class="app-message__topic">${escapeHtml(m.subject || T.withoutSubject)}</span>
      ${data ? badge('error', T.blocked) : badgeLevel(level)}${m.unread ? ' ' + badge('decision', T.newMessage, true) : ''}</span></button>`;
}

function busyAttributes(busy: boolean): string {
  return busy ? ' disabled aria-busy="true"' : '';
}

function draftStateDescription(s: string): { text: string; kind: BadgeKind } {
  const S = T.draftStates;
  switch (s) {
    case 'pending_approval': return { text: S.pending_approval, kind: 'decision' };
    case 'scheduled': return { text: S.scheduled, kind: 'accent' };
    case 'sent': return { text: S.sent, kind: 'ok' };
    case 'cancelled': return { text: S.cancelled, kind: '' };
    case 'failed': return { text: S.failed, kind: 'error' };
    case 'blocked': return { text: S.blocked, kind: 'error' };
    default: return { text: s, kind: '' };
  }
}

export function mountMessages(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-screen-head"><h1>${escapeHtml(T.title)}</h1><div class="too-screen-head__end">
      <button class="too-chip" type="button" id="only-new" aria-pressed="false">${escapeHtml(T.onlyNew)}</button>
      <button class="too-btn too-btn--secondary too-btn--small" type="button" data-action="refresh-mail" aria-label="${escapeHtml(T.downloadAria)}" title="${escapeHtml(T.downloadAria)}">${escapeHtml(T.download)}</button></div></div>
    <div class="app-content app-content--two" id="layout" data-view="list">
      <div class="app-list-column">
        <div class="too-tabs" role="group" aria-label="${escapeHtml(T.filterAria)}">${LABELS.map((e) => `<button type="button" data-label="${e.key}" aria-pressed="${e.key === ''}">${escapeHtml(e.name)}</button>`).join('')}</div>
        <div id="list" class="app-stack" aria-live="polite" aria-busy="true"></div>
        <div class="too-notice">${icon('ok')}<div><div class="too-notice__title">${escapeHtml(T.protectionTitle)}</div><div class="too-notice__description">${escapeHtml(T.protectionDescription)}</div></div></div>
      </div>
      <section class="app-detail" id="detail" aria-label="${escapeHtml(T.title)}"></section>
    </div>`;
  const layout = root.querySelector<HTMLElement>('#layout')!;
  const list = root.querySelector<HTMLElement>('#list')!;
  const detail = root.querySelector<HTMLElement>('#detail')!;
  const onlyNew = root.querySelector<HTMLElement>('#only-new')!;

  let active = true;
  let messages: MailMessageInfo[] = [];
  let drafts: MailDraftInfo[] = [];
  let autonomy: AutonomyList | null = null;
  let label: Label = '';
  let unread = false;
  let selectedId: number | null = null;
  let working = false;
  // Streszczenia wątków są trzymane do opuszczenia ekranu; wartość null oznacza trwające żądanie.
  const summaries = new Map<number, MailSummary | null>();
  const inProgress = new Set<number>(); // Zbiór zawiera zadania kolejki z trwającym zatwierdzeniem lub odrzuceniem.
  const generation = generationCounter();

  const full = (): boolean => app.identity?.level === 'full';

  function renderList(): void {
    list.innerHTML = messages.length === 0
      ? emptyState('message', T.empty.title, label || unread ? T.emptyFilter.description : T.empty.description)
      : `<div class="app-stack app-stack--small">${messages.map((m) => messageRow(m, categoryLevel(autonomy, m.category), m.id === selectedId)).join('')}</div>`;
    list.setAttribute('aria-busy', 'false');
  }

  function draftFor(id: number): MailDraftInfo | undefined {
    return drafts.find((s) => s.messageId === id);
  }

  function renderDetail(): void {
    const m = messages.find((x) => x.id === selectedId);
    layout.dataset['view'] = m ? 'detail' : 'list';
    if (!m) { detail.innerHTML = emptyState('message', T.choose.title, T.choose.description); return; }
    const sender = m.senderName || m.sender;
    const level = categoryLevel(autonomy, m.category);
    const data = hasCommandInContent(m);
    const draft = draftFor(m.id);
    let draftHtml = '';
    if (data) {
      draftHtml = `<div class="too-notice too-notice--warning">${icon('shield')}<div><div class="too-notice__title">${escapeHtml(T.ignored.title)}</div><div class="too-notice__description">${escapeHtml(T.ignored.description)}</div></div></div>`;
    } else if (draft && draft.state === 'summary_only') {
      draftHtml = `<div class="too-notice">${icon('info')}<div><div class="too-notice__title">${escapeHtml(T.summaryOnly.title)}</div><div class="too-notice__description">${escapeHtml(T.summaryOnly.description)}</div></div></div>`;
    } else if (draft && draft.id !== undefined) {
      const s = draftStateDescription(draft.state);
      draftHtml = `<div class="app-row app-row--spread"><span class="too-eyebrow">${escapeHtml(T.draftHeader)}</span>${badge(s.kind, s.text)}</div>
        <div class="app-project" id="project">${escapeHtml(draft.body || '')}</div>
        ${draft.state === 'pending_approval' && draft.jobId !== undefined ? `<div class="app-buttons"><button class="too-btn too-btn--main too-btn--small" type="button" data-action="send" data-job="${draft.jobId}"${busyAttributes(inProgress.has(draft.jobId))}>${icon('send', true)}${escapeHtml(T.send)}</button><button class="too-btn too-btn--quiet too-btn--small" type="button" data-action="reject" data-job="${draft.jobId}"${busyAttributes(inProgress.has(draft.jobId))}>${escapeHtml(T.reject)}</button></div>` : ''}
        ${draft.state === 'scheduled' && draft.jobId !== undefined ? `<div class="app-queue" role="status">${icon('pause')}<div style="flex:1"><div class="too-list__title">${escapeHtml(T.queued)}</div><div class="too-list__description">${escapeHtml(T.queuedDescription)}</div></div><button class="too-btn too-btn--secondary too-btn--small" type="button" data-action="reject" data-job="${draft.jobId}"${busyAttributes(inProgress.has(draft.jobId))}>${escapeHtml(TEXT.general.undo)}</button></div>` : ''}
        <p class="app-meta">${escapeHtml(T.signatureInfo)}</p>`;
    } else {
      draftHtml = `<div class="app-row app-row--spread"><span class="too-eyebrow">${escapeHtml(T.draftHeader)}</span></div>
        <div><button class="too-btn too-btn--main too-btn--small" type="button" data-action="draft" data-id="${m.id}"${working ? ' disabled' : ''}>${icon('edit', true)}${escapeHtml(T.prepareDraft)}</button></div>`;
    }
    detail.innerHTML = `
      <button class="too-btn too-btn--quiet too-btn--small app-back" type="button" data-action="back">${icon('arrow', true)}${escapeHtml(TEXT.general.back)}</button>
      <div class="app-row app-row--spread"><h3 class="app-detail__title">${escapeHtml(sender)}</h3>${data ? badge('error', T.blocked) : badgeLevel(level)}</div>
      <div class="too-card app-card-small"><div class="too-eyebrow" style="margin-bottom:6px">${escapeHtml(t(T.summary, { account: m.account, time: relativeTime(m.receivedAt) }))}</div>
        <p style="font-size:14px"><b>${escapeHtml(m.subject || T.withoutSubject)}</b></p>${m.snippet ? `<p class="app-meta" style="margin-top:6px">${escapeHtml(m.snippet)}</p>` : ''}
        <div class="app-row" style="margin-top:8px">${badge(m.label === 'urgent' ? 'warning' : '', LABEL_NAMES[m.label] ?? m.label)}<span class="app-meta">${escapeHtml(t(T.confidence, { n: Math.round(m.confidence * 100) }))}</span></div>${m.reasons.length ? detailsBlock(t(T.reasonsDetails, { reasons: m.reasons.join('; ') })) : ''}</div>
      ${summaryBlock(m.id)}
      ${draftHtml}
      <div class="too-card app-card-small"><div class="app-category__head"><span>${escapeHtml(m.category)}</span><span class="app-meta">${escapeHtml(t(T.categoryLevel, { n: level }))}</span></div>
        <div class="too-levels" role="group" aria-label="${escapeHtml(t(T.levelAria, { category: m.category }))}">${LEVELS.map((p) => `<button type="button" aria-pressed="${p.level === level}" disabled><b>${p.level}</b>${escapeHtml(p.name)}</button>`).join('')}</div>
        ${full() ? '' : `<p class="app-meta" style="margin-top:8px">${escapeHtml(T.levelReadOnly)}</p>`}</div>`;
  }

  function summaryBlock(id: number): string {
    const summary = summaries.get(id);
    if (summary === undefined) {
      return `<div><button class="too-btn too-btn--secondary too-btn--small" type="button" data-action="summarize" data-id="${id}">${icon('message', true)}${escapeHtml(T.summarizeThread)}</button></div>`;
    }
    if (summary === null) {
      return `<div><button class="too-btn too-btn--secondary too-btn--small" type="button" disabled aria-busy="true">${escapeHtml(T.summarizing)}</button></div>`;
    }
    return `<div class="too-card app-card-small" id="thread-summary"><div class="too-eyebrow" style="margin-bottom:6px">${escapeHtml(T.threadSummary)}</div>
      <p style="font-size:14px;white-space:pre-line">${escapeHtml(summary.summary)}</p>${summary.source === 'snippet' ? `<p class="app-meta" style="margin-top:6px">${escapeHtml(T.summarySnippet)}</p>` : ''}</div>`;
  }

  async function load(): Promise<void> {
    const g = generation.next();
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = skeletonState();
    try {
      const [p, s, a] = await Promise.all([
        app.client.mail(label || undefined, unread),
        app.client.mailDrafts().catch(() => ({ items: [] as MailDraftInfo[] })),
        autonomy ? Promise.resolve(autonomy) : app.client.autonomy().catch(() => null),
      ]);
      if (!active || !generation.current(g)) return; // Starsza odpowiedź (na przykład po zmianie filtra) nie nadpisuje nowszej.
      messages = p.items; drafts = s.items; autonomy = a;
      if (selectedId !== null && !messages.some((m) => m.id === selectedId)) selectedId = null;
      renderList();
      listAppearance(list.querySelector('.app-stack'));
      renderDetail();
    } catch (error) {
      if (!active || !generation.current(g)) return;
      list.innerHTML = errorMessageFrom(error, T.error, 'retry');
      list.setAttribute('aria-busy', 'false');
    }
  }

  function error(e: unknown, fallback: string): void {
    app.toast(titleFromError(e, fallback), 'error');
  }

  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const et = target.closest<HTMLElement>('[data-label]');
    if (et) {
      label = et.dataset['label'] as Label;
      for (const b of root.querySelectorAll<HTMLElement>('[data-label]')) b.setAttribute('aria-pressed', String(b === et));
      void load();
      return;
    }
    if (target.closest('#only-new')) {
      unread = !unread;
      onlyNew.setAttribute('aria-pressed', String(unread));
      void load();
      return;
    }
    const message = target.closest<HTMLElement>('[data-message]');
    if (message) { selectedId = Number(message.dataset['message']); renderList(); renderDetail(); return; }
    const button = target.closest<HTMLElement>('[data-action]');
    const action = button?.dataset['action'];
    if (!button || !action) return;
    const job = Number(button.dataset['job']);
    switch (action) {
      case 'back': selectedId = null; renderList(); renderDetail(); break;
      case 'retry': void load(); break;
      case 'refresh-mail':
        void app.client.refreshMail().then(() => { app.toast(T.downloading); }).catch((e) => error(e, T.downloadError));
        break;
      case 'draft': {
        working = true; renderDetail();
        void app.client.replyDraft(Number(button.dataset['id'])).then((s) => {
          drafts = [s, ...drafts.filter((x) => x.messageId !== s.messageId)];
        }).catch((e) => error(e, T.draftError)).finally(() => { working = false; if (active) renderDetail(); });
        break;
      }
      case 'summarize': {
        const id = Number(button.dataset['id']);
        summaries.set(id, null); renderDetail();
        void app.client.mailSummary(id).then((s) => { summaries.set(id, s); }).catch((e) => {
          summaries.delete(id);
          error(e, T.summaryError);
        }).finally(() => { if (active) renderDetail(); });
        break;
      }
      case 'send':
      case 'reject': {
        const approve = action === 'send';
        void executeQueueTask(inProgress, job, () => (approve ? app.client.approveTask(job) : app.client.rejectTask(job)), () => { if (active) renderDetail(); }).then((w) => {
          if (!active || w.result === 'skipped') return;
          if (w.result === 'ok') app.toast(approve ? T.approved : T.rejected);
          else if (w.result === 'error') { error(w.error, approve ? T.approveError : T.rejectError); return; }
          return load(); // Także po E_CONFLICT: ktoś już rozstrzygnął — lista się odświeża, bez komunikatu o błędzie.
        });
        break;
      }
      default: break;
    }
  });

  // „mail.new” nie istnieje w kontrakcie — poczta odświeża się na zmianę kolejki (zatwierdzenia szkiców) i powiadomienia.
  const unsubscribe = app.listen((k) => { if (k.type === 'queue.changed' || k.type === 'notify.created') void load(); });
  renderDetail();
  void load();
  return () => { active = false; unsubscribe(); };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
