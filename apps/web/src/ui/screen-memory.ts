// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-memory.ts
// Responsibility:   Implements screen-memory.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Pamięć (makieta too-04): wyszukiwanie po znaczeniu, trzy rodzaje, poprawianie i usuwanie z potwierdzeniem oraz „Cofnij” przez 30 s.
// API rdzenia: GET /api/memory/search, GET /api/memory/review, POST /api/memory, PUT/DELETE /api/memory/{id}, POST /api/audit/{id}/undo.
import type { MemoryItem, MemoryKind } from '@danaco-too/contract';
import { form, t, TEXT } from '../text/pl.ts';
import { relativeTime, escapeHtml, icon, badge, emptyState, skeletonState, type BadgeKind } from './html.ts';
import { errorMessageFrom, titleFromError } from './text-html.ts';
import { length, check, setError, required } from './validation.ts';
import { generationCounter } from './screen-messages.ts';
import { UNDO_WINDOW_S as LIMIT_UNDO_S } from '../core/config.ts';
import type { App } from './types.ts';

type KindFilter = 'all' | MemoryKind;

const T = TEXT.memory;
export const KINDS: { kind: MemoryKind; name: string; badge: BadgeKind; description: string }[] = [
  { kind: 'short_term', name: T.kinds.short_term.name, badge: 'accent', description: T.kinds.short_term.description },
  { kind: 'long_term', name: T.kinds.long_term.name, badge: 'too', description: T.kinds.long_term.description },
  { kind: 'process', name: T.kinds.process.name, badge: 'decision', description: T.kinds.process.description },
];

/** Funkcja zwraca źródło wpisu w języku użytkownika; nieznane źródło zostaje bez zmian. */
export function sourceName(source: string): string {
  return (T.sources as Record<string, string>)[source] ?? source;
}

export function kindName(kind: string): string {
  return KINDS.find((r) => r.kind === kind)?.name ?? kind;
}

export function filterEntries(entries: MemoryItem[], filter: KindFilter): MemoryItem[] {
  return filter === 'all' ? entries : entries.filter((w) => w.kind === filter);
}

export function entryTitle(text: string): string {
  const first = text.split('\n')[0]!.trim();
  return first.length > 80 ? `${first.slice(0, 77)}…` : first;
}

function entryCard(w: MemoryItem, selected: boolean, hit: boolean): string {
  const r = KINDS.find((x) => x.kind === w.kind);
  return `<button type="button" class="app-entry${hit ? ' app-entry--hit' : ''}" data-entry="${escapeHtml(w.id)}"${selected ? ' aria-current="true"' : ''}>
    <span class="app-entry__head"><span class="app-entry__title">${escapeHtml(entryTitle(w.text))}</span>${badge(r?.badge ?? '', r?.name ?? w.kind, true)}</span>
    <span class="app-entry__description">${escapeHtml(sourceName(w.source))} · ${escapeHtml(relativeTime(w.createdAt))}${typeof w.distance === 'number' ? ` · ${escapeHtml(t(T.match, { n: (Math.max(0, 1 - w.distance) * 100).toFixed(0) }))}` : ''}</span></button>`;
}

export function mountMemory(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-screen-head"><h1>${escapeHtml(T.title)}</h1><div class="too-screen-head__end">
      <button class="too-btn too-btn--main too-btn--small" type="button" data-action="add">${icon('plus', true)}${escapeHtml(T.add)}</button></div></div>
    <div class="app-content app-content--two" id="layout" data-view="list">
      <div class="app-list-column">
        <div class="app-search">${icon('search', true)}<input id="search" type="search" aria-label="${escapeHtml(T.searchAria)}" placeholder="${escapeHtml(T.searchHint)}" autocomplete="off"><span class="too-kbd" aria-hidden="true">${escapeHtml(T.shortcut)}</span></div>
        <div class="too-tabs" role="group" aria-label="${escapeHtml(T.kindAria)}">
          <button type="button" data-kind="all" aria-pressed="true">${escapeHtml(T.all)}</button>
          ${KINDS.map((r) => `<button type="button" data-kind="${r.kind}" aria-pressed="false">${escapeHtml(r.name)}</button>`).join('')}</div>
        <div id="list" class="app-stack" aria-live="polite" aria-busy="true"></div>
      </div>
      <section class="app-detail" id="detail" aria-label="${escapeHtml(T.content)}"></section>
    </div>
    <div id="undo-place"></div>`;
  const layout = root.querySelector<HTMLElement>('#layout')!;
  const searchField = root.querySelector<HTMLInputElement>('#search')!;
  const list = root.querySelector<HTMLElement>('#list')!;
  const detail = root.querySelector<HTMLElement>('#detail')!;
  const undoSlot = root.querySelector<HTMLElement>('#undo-place')!;

  let active = true;
  let entries: MemoryItem[] = [];
  let mode: 'overview' | 'search' = 'overview';
  let query = '';
  let filter: KindFilter = 'all';
  let selectedId: string | null = null;
  let next = false;
  let delay: number | undefined;
  let undoCounter: number | undefined;
  // Wspólny licznik generacji dla przeglądu i wyszukiwania: starsza odpowiedź (na przykład przegląd po skasowaniu zapytania,
  // który wrócił po nowszym wyszukiwaniu) nie nadpisuje nowszego wyniku.
  const generation = generationCounter();

  function selected(): MemoryItem | undefined {
    return entries.find((w) => w.id === selectedId);
  }

  function renderList(): void {
    const visible = filterEntries(entries, filter);
    if (visible.length === 0) {
      list.innerHTML = mode === 'search'
        ? emptyState('search', T.noHits.title, T.noHits.description)
        : emptyState('memory', T.start.title, T.start.description);
    } else {
      list.innerHTML = `<div class="app-meta">${escapeHtml(mode === 'search' ? `${visible.length} ${form(visible.length, T.hits)}` : T.toReview)}</div>${visible.map((w) => entryCard(w, w.id === selectedId, mode === 'search')).join('')}`;
    }
    list.setAttribute('aria-busy', 'false');
  }

  function renderDetail(): void {
    layout.dataset['view'] = selectedId || next ? 'detail' : 'list';
    if (next) {
      detail.innerHTML = `
        <button class="too-btn too-btn--quiet too-btn--small app-back" type="button" data-action="back">${icon('arrow', true)}${escapeHtml(TEXT.general.back)}</button>
        <h3 class="app-detail__title">${escapeHtml(T.newEntry)}</h3>
        <div class="too-field"><label for="content-new">${escapeHtml(T.content)}</label><textarea id="content-new" rows="5" maxlength="2000" placeholder="${escapeHtml(T.contentHint)}"></textarea></div>
        <div><div class="too-eyebrow" style="margin-bottom:8px">${escapeHtml(T.kind)}</div>${kindSegment('short_term')}</div>
        <div class="app-buttons"><button class="too-btn too-btn--main" type="button" data-action="save-new">${escapeHtml(T.saveEntry)}</button><button class="too-btn too-btn--secondary" type="button" data-action="back">${escapeHtml(TEXT.general.cancel)}</button></div>`;
      return;
    }
    const w = selected();
    if (!w) {
      detail.innerHTML = emptyState('memory', T.choose.title, T.choose.description);
      return;
    }
    const r = KINDS.find((x) => x.kind === w.kind);
    detail.innerHTML = `
      <button class="too-btn too-btn--quiet too-btn--small app-back" type="button" data-action="back">${icon('arrow', true)}${escapeHtml(TEXT.general.back)}</button>
      <div class="app-row">${badge(r?.badge ?? '', r?.name ?? w.kind, true)}<span class="app-meta">${escapeHtml(r?.description ?? '')}</span></div>
      <div class="too-field"><label for="content">${escapeHtml(T.content)}</label><textarea id="content" rows="5" maxlength="2000">${escapeHtml(w.text)}</textarea></div>
      <div class="app-fields"><div class="app-field"><span>${escapeHtml(T.fieldSource)}</span><b>${escapeHtml(sourceName(w.source))}</b></div><div class="app-field"><span>${escapeHtml(T.fieldSaved)}</span><b>${escapeHtml(relativeTime(w.createdAt))}</b></div>
        <div class="app-field"><span>${escapeHtml(T.fieldConfidence)}</span><b class="too-num">${Math.round(w.confidence * 100)} %</b></div><div class="app-field"><span>${escapeHtml(T.fieldIdentifier)}</span><b class="too-mono app-truncate">${escapeHtml(w.id.slice(0, 8))}</b></div></div>
      <div><div class="too-eyebrow" style="margin-bottom:8px">${escapeHtml(T.kind)}</div>${kindSegment(w.kind)}</div>
      <div class="app-buttons"><button class="too-btn too-btn--main" type="button" data-action="save" style="flex:1">${escapeHtml(T.saveChanges)}</button>
        <button class="too-btn too-btn--remove" type="button" data-action="remove">${icon('trash', true)}${escapeHtml(TEXT.general.remove)}</button></div>
      <div id="dialog-place"></div>`;
  }

  function kindSegment(current: MemoryKind): string {
    return `<div class="too-segment" role="group" aria-label="${escapeHtml(T.kindAria)}" id="segment-kind" style="display:flex">${KINDS.map((r) =>
      `<button type="button" data-entry-kind="${r.kind}" aria-pressed="${r.kind === current}" style="flex:1">${escapeHtml(r.name)}</button>`).join('')}</div>`;
  }

  function showError(error: unknown, fallback: string): void {
    app.toast(titleFromError(error, fallback), 'error');
  }

  async function loadBrowse(): Promise<void> {
    const g = generation.next();
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = skeletonState();
    try {
      const result = await app.client.memoryOverview();
      if (!active || !generation.current(g)) return;
      mode = 'overview';
      const local = entries.filter((w) => !result.items.some((x) => x.id === w.id));
      entries = [...local, ...result.items];
      renderList();
    } catch (error) {
      if (!active || !generation.current(g)) return;
      list.innerHTML = errorMessageFrom(error, T.loadError, 'retry');
      list.setAttribute('aria-busy', 'false');
    }
  }

  async function search(): Promise<void> {
    const q = query.trim();
    if (!q) { entries = []; mode = 'overview'; await loadBrowse(); return; }
    const g = generation.next();
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = skeletonState();
    try {
      const result = await app.client.memorySearch(q);
      if (!active || !generation.current(g)) return;
      mode = 'search';
      entries = result.items;
      if (selectedId && !entries.some((w) => w.id === selectedId)) selectedId = null;
      renderList();
      renderDetail();
    } catch (error) {
      if (!active || !generation.current(g)) return;
      list.innerHTML = errorMessageFrom(error, T.searchError, 'retry');
      list.setAttribute('aria-busy', 'false');
    }
  }

  function showUndo(id: string, undoAuditId: number): void {
    let remaining = LIMIT_UNDO_S;
    window.clearInterval(undoCounter);
    const renderToast = (): void => {
      undoSlot.innerHTML = `<div class="app-toast-undo too-toast too-glass" role="status">${icon('trash')}<span style="flex:1;font-size:13.5px">${escapeHtml(T.removed)}</span><button class="too-btn too-btn--quiet too-btn--small" type="button" data-undo-removal="${undoAuditId}" data-entry-id="${escapeHtml(id)}">${escapeHtml(t(T.undoCounter, { n: remaining }))}</button></div>`;
    };
    renderToast();
    undoCounter = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) { window.clearInterval(undoCounter); undoSlot.innerHTML = ''; return; }
      renderToast();
    }, 1000);
  }

  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const kind = target.closest<HTMLElement>('[data-kind]');
    if (kind) {
      filter = kind.dataset['kind'] as KindFilter;
      for (const b of root.querySelectorAll<HTMLElement>('[data-kind]')) b.setAttribute('aria-pressed', String(b === kind));
      renderList();
      return;
    }
    const entry = target.closest<HTMLElement>('[data-entry]');
    if (entry) { selectedId = entry.dataset['entry']!; next = false; renderList(); renderDetail(); return; }
    const entryKind = target.closest<HTMLElement>('[data-entry-kind]');
    if (entryKind) {
      for (const b of root.querySelectorAll<HTMLElement>('[data-entry-kind]')) b.setAttribute('aria-pressed', String(b === entryKind));
      return;
    }
    const undoRemoval = target.closest<HTMLElement>('[data-undo-removal]');
    if (undoRemoval) {
      const auditId = Number(undoRemoval.dataset['undoRemoval']);
      window.clearInterval(undoCounter);
      undoSlot.innerHTML = '';
      void app.client.undo(auditId).then(() => { app.toast(T.restored); return searchOrBrowse(); })
        .catch((e) => showError(e, T.undoError));
      return;
    }
    const action = target.closest<HTMLElement>('[data-action]')?.dataset['action'];
    if (!action) return;
    const content = (): string => root.querySelector<HTMLTextAreaElement>('#content, #content-new')?.value.trim() ?? '';
    /** Walidacja treści wpisu w polu (komunikat pod polem, ognisko na polu); `true`, gdy treść jest poprawna. */
    const contentValid = (): boolean => {
      const field = root.querySelector<HTMLTextAreaElement>('#content, #content-new');
      if (!field) return false;
      const message = check(field.value, [required, length(2, 2000)]);
      setError(field, message, { signal: true });
      if (message) field.focus();
      return message === null;
    };
    const kindFromForm = (): MemoryKind => (root.querySelector<HTMLElement>('[data-entry-kind][aria-pressed=true]')?.dataset['entryKind'] ?? 'short_term') as MemoryKind;
    switch (action) {
      case 'add': next = true; selectedId = null; renderList(); renderDetail(); root.querySelector<HTMLElement>('#content-new')?.focus(); break;
      case 'back': next = false; selectedId = null; renderList(); renderDetail(); break;
      case 'retry': void searchOrBrowse(); break;
      case 'save-new': {
        const text = content();
        if (!contentValid()) break;
        void app.client.memorySave({ kind: kindFromForm(), text: text, source: 'user' }).then((w) => {
          entries = [w, ...entries]; selectedId = w.id; next = false; app.toast(T.wasSaved); renderList(); renderDetail();
        }).catch((e) => showError(e, T.saveError));
        break;
      }
      case 'save': {
        const w = selected();
        const text = content();
        if (!w || !contentValid()) break;
        void app.client.memoryChange(w.id, { text: text, kind: kindFromForm() }).then((n) => {
          entries = entries.map((x) => (x.id === n.id ? { ...x, ...n } : x)); app.toast(T.changesSaved); renderList(); renderDetail();
        }).catch((e) => showError(e, T.changesError));
        break;
      }
      case 'remove': {
        const slot = root.querySelector<HTMLElement>('#dialog-place');
        if (slot) slot.innerHTML = `<div class="app-dialog too-glass" role="alertdialog" aria-labelledby="dialog-title"><h3 id="dialog-title">${escapeHtml(T.removeTitle)}</h3><p>${escapeHtml(t(T.removeDescription, { n: LIMIT_UNDO_S }))}</p><div class="app-buttons"><button class="too-btn app-remove-yes" type="button" data-action="remove-yes" style="flex:1">${escapeHtml(TEXT.general.remove)}</button><button class="too-btn too-btn--secondary" type="button" data-action="remove-no" style="flex:1">${escapeHtml(TEXT.general.cancel)}</button></div></div>`;
        break;
      }
      case 'remove-no': { const m = root.querySelector<HTMLElement>('#dialog-place'); if (m) m.innerHTML = ''; break; }
      case 'remove-yes': {
        const w = selected();
        if (!w) break;
        void app.client.memoryRemove(w.id).then((result) => {
          entries = entries.filter((x) => x.id !== w.id); selectedId = null; renderList(); renderDetail();
          if (typeof result.undoAuditId === 'number') showUndo(w.id, result.undoAuditId);
        }).catch((e) => showError(e, T.deletionError));
        break;
      }
      default: break;
    }
  });

  async function searchOrBrowse(): Promise<void> {
    if (query.trim()) await search(); else await loadBrowse();
  }

  searchField.addEventListener('input', () => {
    query = searchField.value;
    window.clearTimeout(delay);
    delay = window.setTimeout(() => void search(), 350);
  });
  searchField.addEventListener('keydown', (z) => { if (z.key === 'Enter') { window.clearTimeout(delay); void search(); } });
  const shortcutHandler = (z: KeyboardEvent): void => { if ((z.ctrlKey || z.metaKey) && z.key.toLowerCase() === 'k') { z.preventDefault(); searchField.focus(); } };
  document.addEventListener('keydown', shortcutHandler);

  renderDetail();
  void loadBrowse();
  return () => { active = false; window.clearTimeout(delay); window.clearInterval(undoCounter); document.removeEventListener('keydown', shortcutHandler); };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
