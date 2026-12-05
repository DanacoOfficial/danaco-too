// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Wiadomości (makieta too-06): poczta z poziomem autonomii, podsumowanie, projekt odpowiedzi i zatwierdzenie.
// API rdzenia: GET /api/mail, POST /api/mail/refresh, GET /api/mail/drafts, POST /api/mail/{id}/draft, POST /api/queue/{id}/approve|odrzuc, GET /api/autonomy.
import type { AutonomyList, MailDraftInfo, MailMessageInfo } from '@danaco-too/contract';
import { CoreError } from '../core/client.ts';
import { t, TEXT } from '../text/pl.ts';
import { relativeTime, esc, icon, initials, badge, emptyState, skeletonState, type BadgeKind } from './html.ts';
import { detailsBlock, errorMessageFrom, titleZError } from './text-html.ts';
import { listAppearance } from './motion.ts';
import type { App } from './types.ts';

type Label = '' | 'urgent' | 'important' | 'info';

const T = TEXT.messages;
const LABELS: { key: Label; name: string }[] = [
  { key: '', name: T.labels[''] }, { key: 'urgent', name: T.labels.urgent }, { key: 'important', name: T.labels.important }, { key: 'info', name: T.labels.info },
];
const LABEL_NAMES: Record<string, string> = T.labelNames;
const BADGE_KINDS: BadgeKind[] = ['', 'akcent', 'too', 'too'];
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

export type TaskResult = { result: 'ok' } | { result: 'konflikt' } | { result: 'blad'; error: unknown } | { result: 'pominieto' };

/**
 * Zatwierdzenie lub odrzucenie zadania z kolejki: do końca żądania zadanie jest w `wToku` (przyciski dostają disabled
 * i aria-busy przy każdym rysowaniu), drugie kliknięcie jest pomijane. E_CONFLICT (ktoś już rozstrzygnął) to nie błąd
 * dla użytkownika — wynik „konflikt” oznacza odświeżenie listy bez komunikatu o błędzie.
 */
export async function executeQueueTask(inProgress: Set<number>, job: number, task: () => Promise<unknown>, refresh: () => void): Promise<TaskResult> {
  if (inProgress.has(job)) return { result: 'pominieto' };
  inProgress.add(job);
  refresh();
  try {
    await task();
    return { result: 'ok' };
  } catch (error) {
    return error instanceof CoreError && error.code === 'E_CONFLICT' ? { result: 'konflikt' } : { result: 'blad', error };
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
  return `<button type="button" class="app-wiad${data ? ' app-wiad--dane' : ''}" data-wiad="${m.id}"${selected ? ' aria-current="true"' : ''}>
    <span class="app-wiad__awatar" style="${data ? 'background:var(--too-blad-tlo);color:var(--too-blad)' : `background:${gradient(sender)}`}">${data ? icon('tarcza', true) : esc(initials(sender))}</span>
    <span class="app-wiad__tresc"><span class="app-wiad__nadawca"><span class="app-ucinaj">${esc(sender)}</span><span>${esc(relativeTime(m.receivedAt))}</span></span>
      <span class="app-wiad__temat">${esc(m.subject || T.withoutSubject)}</span>
      ${data ? badge('blad', T.blocked) : badgeLevel(level)}${m.unread ? ' ' + badge('decyzja', T.fresh, true) : ''}</span></button>`;
}

function busyAttributes(busy: boolean): string {
  return busy ? ' disabled aria-busy="true"' : '';
}

function draftStateDescription(s: string): { text: string; kind: BadgeKind } {
  const S = T.draftStates;
  switch (s) {
    case 'pending_approval': return { text: S.pending_approval, kind: 'decyzja' };
    case 'scheduled': return { text: S.scheduled, kind: 'akcent' };
    case 'sent': return { text: S.sent, kind: 'ok' };
    case 'cancelled': return { text: S.cancelled, kind: '' };
    case 'failed': return { text: S.failed, kind: 'blad' };
    case 'blocked': return { text: S.blocked, kind: 'blad' };
    default: return { text: s, kind: '' };
  }
}

export function mountMessages(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.title)}</h2><div class="too-ekran-glowa__koniec">
      <button class="too-chip" type="button" id="tylko-nowe" aria-pressed="false">${esc(T.onlyNew)}</button>
      <button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="odswiez-poczte" aria-label="${esc(T.downloadAria)}" title="${esc(T.downloadAria)}">${esc(T.download)}</button></div></div>
    <div class="app-tresc app-tresc--dwie" id="uklad" data-widok="lista">
      <div class="app-kolumna-listy">
        <div class="too-zakladki" role="group" aria-label="${esc(T.filterAria)}">${LABELS.map((e) => `<button type="button" data-etykieta="${e.key}" aria-pressed="${e.key === ''}">${esc(e.name)}</button>`).join('')}</div>
        <div id="lista" class="app-stos" aria-live="polite" aria-busy="true"></div>
        <div class="too-komunikat">${icon('ok')}<div><div class="too-komunikat__tytul">${esc(T.protectionTitle)}</div><div class="too-komunikat__opis">${esc(T.protectionDescription)}</div></div></div>
      </div>
      <section class="app-szczegol" id="szczegol" aria-label="${esc(T.title)}"></section>
    </div>`;
  const layout = root.querySelector<HTMLElement>('#uklad')!;
  const list = root.querySelector<HTMLElement>('#lista')!;
  const detail = root.querySelector<HTMLElement>('#szczegol')!;
  const onlyNew = root.querySelector<HTMLElement>('#tylko-nowe')!;

  let active = true;
  let messages: MailMessageInfo[] = [];
  let drafts: MailDraftInfo[] = [];
  let autonomy: AutonomyList | null = null;
  let label: Label = '';
  let unread = false;
  let selectedId: number | null = null;
  let working = false;
  const inProgress = new Set<number>(); // zadania kolejki z trwającym zatwierdzeniem lub odrzuceniem
  const generation = generationCounter();

  const full = (): boolean => app.identity?.level === 'full';

  function renderList(): void {
    list.innerHTML = messages.length === 0
      ? emptyState('wiadomosc', T.empty.title, label || unread ? T.emptyFilter.description : T.empty.description)
      : `<div class="app-stos app-stos--male">${messages.map((m) => messageRow(m, categoryLevel(autonomy, m.category), m.id === selectedId)).join('')}</div>`;
    list.setAttribute('aria-busy', 'false');
  }

  function draftFor(id: number): MailDraftInfo | undefined {
    return drafts.find((s) => s.messageId === id);
  }

  function renderDetail(): void {
    const m = messages.find((x) => x.id === selectedId);
    layout.dataset['widok'] = m ? 'szczegol' : 'lista';
    if (!m) { detail.innerHTML = emptyState('wiadomosc', T.choose.title, T.choose.description); return; }
    const sender = m.senderName || m.sender;
    const level = categoryLevel(autonomy, m.category);
    const data = hasCommandInContent(m);
    const draft = draftFor(m.id);
    let draftHtml = '';
    if (data) {
      draftHtml = `<div class="too-komunikat too-komunikat--uwaga">${icon('tarcza')}<div><div class="too-komunikat__tytul">${esc(T.ignored.title)}</div><div class="too-komunikat__opis">${esc(T.ignored.description)}</div></div></div>`;
    } else if (draft && draft.state === 'summary_only') {
      draftHtml = `<div class="too-komunikat">${icon('info')}<div><div class="too-komunikat__tytul">${esc(T.summaryOnly.title)}</div><div class="too-komunikat__opis">${esc(T.summaryOnly.description)}</div></div></div>`;
    } else if (draft && draft.id !== undefined) {
      const s = draftStateDescription(draft.state);
      draftHtml = `<div class="app-rzad app-rzad--rozpiete"><span class="too-nadtytul">${esc(T.draftHeader)}</span>${badge(s.kind, s.text)}</div>
        <div class="app-projekt" id="projekt">${esc(draft.body || '')}</div>
        ${draft.state === 'pending_approval' && draft.jobId !== undefined ? `<div class="app-przyciski"><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="wyslij" data-job="${draft.jobId}"${busyAttributes(inProgress.has(draft.jobId))}>${icon('wyslij', true)}${esc(T.send)}</button><button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odrzuc" data-job="${draft.jobId}"${busyAttributes(inProgress.has(draft.jobId))}>${esc(T.reject)}</button></div>` : ''}
        ${draft.state === 'scheduled' && draft.jobId !== undefined ? `<div class="app-kolejka" role="status">${icon('pauza')}<div style="flex:1"><div class="too-lista__tytul">${esc(T.queued)}</div><div class="too-lista__opis">${esc(T.queuedDescription)}</div></div><button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="odrzuc" data-job="${draft.jobId}"${busyAttributes(inProgress.has(draft.jobId))}>${esc(TEXT.general.undo)}</button></div>` : ''}
        <p class="app-meta">${esc(T.signatureInfo)}</p>`;
    } else {
      draftHtml = `<div class="app-rzad app-rzad--rozpiete"><span class="too-nadtytul">${esc(T.draftHeader)}</span></div>
        <div><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="szkic" data-id="${m.id}"${working ? ' disabled' : ''}>${icon('edytuj', true)}${esc(T.prepareDraft)}</button></div>`;
    }
    detail.innerHTML = `
      <button class="too-btn too-btn--cichy too-btn--maly app-wstecz" type="button" data-akcja="wstecz">${icon('strzalka', true)}${esc(TEXT.general.back)}</button>
      <div class="app-rzad app-rzad--rozpiete"><h3 class="app-szczegol__tytul">${esc(sender)}</h3>${data ? badge('blad', T.blocked) : badgeLevel(level)}</div>
      <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:6px">${esc(t(T.summary, { account: m.account, time: relativeTime(m.receivedAt) }))}</div>
        <p style="font-size:14px"><b>${esc(m.subject || T.withoutSubject)}</b></p>${m.snippet ? `<p class="app-meta" style="margin-top:6px">${esc(m.snippet)}</p>` : ''}
        <div class="app-rzad" style="margin-top:8px">${badge(m.label === 'urgent' ? 'uwaga' : '', LABEL_NAMES[m.label] ?? m.label)}<span class="app-meta">${esc(t(T.confidence, { n: Math.round(m.confidence * 100) }))}</span></div>${m.reasons.length ? detailsBlock(t(T.reasonsDetails, { reasons: m.reasons.join('; ') })) : ''}</div>
      ${draftHtml}
      <div class="too-karta app-karta-mala"><div class="app-kategoria__glowa"><span>${esc(m.category)}</span><span class="app-meta">${esc(t(T.categoryLevel, { n: level }))}</span></div>
        <div class="too-poziomy" role="group" aria-label="${esc(t(T.levelAria, { category: m.category }))}">${LEVELS.map((p) => `<button type="button" aria-pressed="${p.level === level}" disabled><b>${p.level}</b>${esc(p.name)}</button>`).join('')}</div>
        ${full() ? '' : `<p class="app-meta" style="margin-top:8px">${esc(T.levelReadOnly)}</p>`}</div>`;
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
      if (!active || !generation.current(g)) return; // starsza odpowiedź (np. po zmianie filtra) nie nadpisuje nowszej
      messages = p.items; drafts = s.items; autonomy = a;
      if (selectedId !== null && !messages.some((m) => m.id === selectedId)) selectedId = null;
      renderList();
      listAppearance(list.querySelector('.app-stos'));
      renderDetail();
    } catch (error) {
      if (!active || !generation.current(g)) return;
      list.innerHTML = errorMessageFrom(error, T.error, 'ponow');
      list.setAttribute('aria-busy', 'false');
    }
  }

  function error(e: unknown, fallback: string): void {
    app.toast(titleZError(e, fallback), 'blad');
  }

  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const et = target.closest<HTMLElement>('[data-etykieta]');
    if (et) {
      label = et.dataset['etykieta'] as Label;
      for (const b of root.querySelectorAll<HTMLElement>('[data-etykieta]')) b.setAttribute('aria-pressed', String(b === et));
      void load();
      return;
    }
    if (target.closest('#tylko-nowe')) {
      unread = !unread;
      onlyNew.setAttribute('aria-pressed', String(unread));
      void load();
      return;
    }
    const message = target.closest<HTMLElement>('[data-wiad]');
    if (message) { selectedId = Number(message.dataset['wiad']); renderList(); renderDetail(); return; }
    const button = target.closest<HTMLElement>('[data-akcja]');
    const action = button?.dataset['akcja'];
    if (!button || !action) return;
    const job = Number(button.dataset['job']);
    switch (action) {
      case 'wstecz': selectedId = null; renderList(); renderDetail(); break;
      case 'ponow': void load(); break;
      case 'odswiez-poczte':
        void app.client.refreshMail().then(() => { app.toast(T.downloading); }).catch((e) => error(e, T.downloadError));
        break;
      case 'szkic': {
        working = true; renderDetail();
        void app.client.replyDraft(Number(button.dataset['id'])).then((s) => {
          drafts = [s, ...drafts.filter((x) => x.messageId !== s.messageId)];
        }).catch((e) => error(e, T.draftError)).finally(() => { working = false; if (active) renderDetail(); });
        break;
      }
      case 'wyslij':
      case 'odrzuc': {
        const approve = action === 'wyslij';
        void executeQueueTask(inProgress, job, () => (approve ? app.client.approveTask(job) : app.client.rejectTask(job)), () => { if (active) renderDetail(); }).then((w) => {
          if (!active || w.result === 'pominieto') return;
          if (w.result === 'ok') app.toast(approve ? T.approved : T.rejected);
          else if (w.result === 'blad') { error(w.error, approve ? T.approveError : T.rejectError); return; }
          return load(); // także po E_CONFLICT: ktoś już rozstrzygnął — lista się odświeża, bez komunikatu o błędzie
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
