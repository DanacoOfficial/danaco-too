// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Pamięć (makieta too-04): wyszukiwanie po znaczeniu, trzy rodzaje, poprawianie i usuwanie z potwierdzeniem oraz „Cofnij” przez 30 s.
// API rdzenia: GET /api/memory/search, GET /api/memory/review, POST /api/memory, PUT/DELETE /api/memory/{id}, POST /api/audit/{id}/undo.
import type { MemoryItem, MemoryKind } from '@danaco-too/contract';
import { form, t, TEXT } from '../text/pl.ts';
import { relativeTime, esc, icon, badge, emptyState, skeletonState, type BadgeKind } from './html.ts';
import { errorMessageFrom, titleZError } from './text-html.ts';
import { length, check, setError, required } from './validation.ts';
import { generationCounter } from './screen-messages.ts';
import type { App } from './types.ts';

type KindFilter = 'wszystko' | MemoryKind;

const T = TEXT.memory;
export const KINDS: { kind: MemoryKind; name: string; badge: BadgeKind; description: string }[] = [
  { kind: 'short_term', name: T.kinds.short_term.name, badge: 'akcent', description: T.kinds.short_term.description },
  { kind: 'long_term', name: T.kinds.long_term.name, badge: 'too', description: T.kinds.long_term.description },
  { kind: 'process', name: T.kinds.process.name, badge: 'decyzja', description: T.kinds.process.description },
];

/** Źródło wpisu w języku użytkownika; nieznane źródło bez zmian. */
export function sourceName(source: string): string {
  return (T.sources as Record<string, string>)[source] ?? source;
}
const LIMIT_UNDO_S = 30;

export function kindName(kind: string): string {
  return KINDS.find((r) => r.kind === kind)?.name ?? kind;
}

export function filterEntries(entries: MemoryItem[], filter: KindFilter): MemoryItem[] {
  return filter === 'wszystko' ? entries : entries.filter((w) => w.kind === filter);
}

export function entryTitle(text: string): string {
  const first = text.split('\n')[0]!.trim();
  return first.length > 80 ? `${first.slice(0, 77)}…` : first;
}

function entryCard(w: MemoryItem, selected: boolean, hit: boolean): string {
  const r = KINDS.find((x) => x.kind === w.kind);
  return `<button type="button" class="app-wpis${hit ? ' app-wpis--trafienie' : ''}" data-wpis="${esc(w.id)}"${selected ? ' aria-current="true"' : ''}>
    <span class="app-wpis__glowa"><span class="app-wpis__tytul">${esc(entryTitle(w.text))}</span>${badge(r?.badge ?? '', r?.name ?? w.kind, true)}</span>
    <span class="app-wpis__opis">${esc(sourceName(w.source))} · ${esc(relativeTime(w.createdAt))}${typeof w.distance === 'number' ? ` · ${esc(t(T.match, { n: (Math.max(0, 1 - w.distance) * 100).toFixed(0) }))}` : ''}</span></button>`;
}

export function mountMemory(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.title)}</h2><div class="too-ekran-glowa__koniec">
      <button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="dodaj">${icon('plus', true)}${esc(T.add)}</button></div></div>
    <div class="app-tresc app-tresc--dwie" id="uklad" data-widok="lista">
      <div class="app-kolumna-listy">
        <div class="app-szukaj">${icon('szukaj', true)}<input id="szukaj" type="search" aria-label="${esc(T.searchAria)}" placeholder="${esc(T.searchHint)}" autocomplete="off"><span class="too-kbd" aria-hidden="true">${esc(T.hash)}</span></div>
        <div class="too-zakladki" role="group" aria-label="${esc(T.kindAria)}">
          <button type="button" data-rodzaj="wszystko" aria-pressed="true">${esc(T.all)}</button>
          ${KINDS.map((r) => `<button type="button" data-rodzaj="${r.kind}" aria-pressed="false">${esc(r.name)}</button>`).join('')}</div>
        <div id="lista" class="app-stos" aria-live="polite" aria-busy="true"></div>
      </div>
      <section class="app-szczegol" id="szczegol" aria-label="${esc(T.content)}"></section>
    </div>
    <div id="cofnij-miejsce"></div>`;
  const layout = root.querySelector<HTMLElement>('#uklad')!;
  const searchField = root.querySelector<HTMLInputElement>('#szukaj')!;
  const list = root.querySelector<HTMLElement>('#lista')!;
  const detail = root.querySelector<HTMLElement>('#szczegol')!;
  const undoSlot = root.querySelector<HTMLElement>('#cofnij-miejsce')!;

  let active = true;
  let entries: MemoryItem[] = [];
  let mode: 'przeglad' | 'szukaj' = 'przeglad';
  let query = '';
  let filter: KindFilter = 'wszystko';
  let selectedId: string | null = null;
  let next = false;
  let delay: number | undefined;
  let undoCounter: number | undefined;
  // Wspólny licznik generacji dla przeglądu i wyszukiwania: starsza odpowiedź (np. przegląd po skasowaniu zapytania,
  // który wrócił po nowszym wyszukiwaniu) nie nadpisuje nowszego wyniku.
  const generation = generationCounter();

  function selected(): MemoryItem | undefined {
    return entries.find((w) => w.id === selectedId);
  }

  function renderList(): void {
    const visible = filterEntries(entries, filter);
    if (visible.length === 0) {
      list.innerHTML = mode === 'szukaj'
        ? emptyState('szukaj', T.noHits.title, T.noHits.description)
        : emptyState('pamiec', T.start.title, T.start.description);
    } else {
      list.innerHTML = `<div class="app-meta">${esc(mode === 'szukaj' ? `${visible.length} ${form(visible.length, T.hits)}` : T.doOverview)}</div>${visible.map((w) => entryCard(w, w.id === selectedId, mode === 'szukaj')).join('')}`;
    }
    list.setAttribute('aria-busy', 'false');
  }

  function renderDetail(): void {
    layout.dataset['widok'] = selectedId || next ? 'szczegol' : 'lista';
    if (next) {
      detail.innerHTML = `
        <button class="too-btn too-btn--cichy too-btn--maly app-wstecz" type="button" data-akcja="wstecz">${icon('strzalka', true)}${esc(TEXT.general.back)}</button>
        <h3 class="app-szczegol__tytul">${esc(T.newEntry)}</h3>
        <div class="too-pole"><label for="tresc-nowy">${esc(T.content)}</label><textarea id="tresc-nowy" rows="5" maxlength="2000" placeholder="${esc(T.contentHint)}"></textarea></div>
        <div><div class="too-nadtytul" style="margin-bottom:8px">${esc(T.kind)}</div>${kindSegment('short_term')}</div>
        <div class="app-przyciski"><button class="too-btn too-btn--glowny" type="button" data-akcja="zapisz-nowy">${esc(T.saveEntry)}</button><button class="too-btn too-btn--wtorny" type="button" data-akcja="wstecz">${esc(TEXT.general.cancel)}</button></div>`;
      return;
    }
    const w = selected();
    if (!w) {
      detail.innerHTML = emptyState('pamiec', T.choose.title, T.choose.description);
      return;
    }
    const r = KINDS.find((x) => x.kind === w.kind);
    detail.innerHTML = `
      <button class="too-btn too-btn--cichy too-btn--maly app-wstecz" type="button" data-akcja="wstecz">${icon('strzalka', true)}${esc(TEXT.general.back)}</button>
      <div class="app-rzad">${badge(r?.badge ?? '', r?.name ?? w.kind, true)}<span class="app-meta">${esc(r?.description ?? '')}</span></div>
      <div class="too-pole"><label for="tresc">${esc(T.content)}</label><textarea id="tresc" rows="5" maxlength="2000">${esc(w.text)}</textarea></div>
      <div class="app-pola"><div class="app-pole"><span>${esc(T.fieldSource)}</span><b>${esc(sourceName(w.source))}</b></div><div class="app-pole"><span>${esc(T.fieldSaved)}</span><b>${esc(relativeTime(w.createdAt))}</b></div>
        <div class="app-pole"><span>${esc(T.fieldConfidence)}</span><b class="too-num">${Math.round(w.confidence * 100)} %</b></div><div class="app-pole"><span>${esc(T.fieldIdentifier)}</span><b class="too-mono app-ucinaj">${esc(w.id.slice(0, 8))}</b></div></div>
      <div><div class="too-nadtytul" style="margin-bottom:8px">${esc(T.kind)}</div>${kindSegment(w.kind)}</div>
      <div class="app-przyciski"><button class="too-btn too-btn--glowny" type="button" data-akcja="zapisz" style="flex:1">${esc(T.saveChanges)}</button>
        <button class="too-btn too-btn--usun" type="button" data-akcja="usun">${icon('kosz', true)}${esc(TEXT.general.remove)}</button></div>
      <div id="dialog-miejsce"></div>`;
  }

  function kindSegment(current: MemoryKind): string {
    return `<div class="too-segment" role="group" aria-label="${esc(T.kindAria)}" id="segment-rodzaju" style="display:flex">${KINDS.map((r) =>
      `<button type="button" data-rodzaj-wpisu="${r.kind}" aria-pressed="${r.kind === current}" style="flex:1">${esc(r.name)}</button>`).join('')}</div>`;
  }

  function showError(error: unknown, fallback: string): void {
    app.toast(titleZError(error, fallback), 'blad');
  }

  async function loadBrowse(): Promise<void> {
    const g = generation.next();
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = skeletonState();
    try {
      const result = await app.client.memoryOverview();
      if (!active || !generation.current(g)) return;
      mode = 'przeglad';
      const local = entries.filter((w) => !result.items.some((x) => x.id === w.id));
      entries = [...local, ...result.items];
      renderList();
    } catch (error) {
      if (!active || !generation.current(g)) return;
      list.innerHTML = errorMessageFrom(error, T.loadError, 'ponow');
      list.setAttribute('aria-busy', 'false');
    }
  }

  async function search(): Promise<void> {
    const q = query.trim();
    if (!q) { entries = []; mode = 'przeglad'; await loadBrowse(); return; }
    const g = generation.next();
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = skeletonState();
    try {
      const result = await app.client.memorySearch(q);
      if (!active || !generation.current(g)) return;
      mode = 'szukaj';
      entries = result.items;
      if (selectedId && !entries.some((w) => w.id === selectedId)) selectedId = null;
      renderList();
      renderDetail();
    } catch (error) {
      if (!active || !generation.current(g)) return;
      list.innerHTML = errorMessageFrom(error, T.searchError, 'ponow');
      list.setAttribute('aria-busy', 'false');
    }
  }

  function showUndo(id: string, undoAuditId: number): void {
    let remaining = LIMIT_UNDO_S;
    window.clearInterval(undoCounter);
    const renderToast = (): void => {
      undoSlot.innerHTML = `<div class="app-toast-cofnij too-toast too-szklo" role="status">${icon('kosz')}<span style="flex:1;font-size:13.5px">${esc(T.removed)}</span><button class="too-btn too-btn--cichy too-btn--maly" type="button" data-cofnij-usuniecie="${undoAuditId}" data-id-wpisu="${esc(id)}">${esc(t(T.undoCounter, { n: remaining }))}</button></div>`;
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
    const kind = target.closest<HTMLElement>('[data-rodzaj]');
    if (kind) {
      filter = kind.dataset['rodzaj'] as KindFilter;
      for (const b of root.querySelectorAll<HTMLElement>('[data-rodzaj]')) b.setAttribute('aria-pressed', String(b === kind));
      renderList();
      return;
    }
    const entry = target.closest<HTMLElement>('[data-wpis]');
    if (entry) { selectedId = entry.dataset['wpis']!; next = false; renderList(); renderDetail(); return; }
    const entryKind = target.closest<HTMLElement>('[data-rodzaj-wpisu]');
    if (entryKind) {
      for (const b of root.querySelectorAll<HTMLElement>('[data-rodzaj-wpisu]')) b.setAttribute('aria-pressed', String(b === entryKind));
      return;
    }
    const undoRemoval = target.closest<HTMLElement>('[data-cofnij-usuniecie]');
    if (undoRemoval) {
      const auditId = Number(undoRemoval.dataset['cofnijUsuniecie']);
      window.clearInterval(undoCounter);
      undoSlot.innerHTML = '';
      void app.client.undo(auditId).then(() => { app.toast(T.restored); return searchOrBrowse(); })
        .catch((e) => showError(e, T.errorUndo));
      return;
    }
    const action = target.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    if (!action) return;
    const content = (): string => root.querySelector<HTMLTextAreaElement>('#tresc, #tresc-nowy')?.value.trim() ?? '';
    /** Walidacja treści wpisu w polu (komunikat pod polem, ognisko na polu); `true`, gdy treść jest poprawna. */
    const contentValid = (): boolean => {
      const field = root.querySelector<HTMLTextAreaElement>('#tresc, #tresc-nowy');
      if (!field) return false;
      const message = check(field.value, [required, length(2, 2000)]);
      setError(field, message, { signal: true });
      if (message) field.focus();
      return message === null;
    };
    const kindFromForm = (): MemoryKind => (root.querySelector<HTMLElement>('[data-rodzaj-wpisu][aria-pressed=true]')?.dataset['rodzajWpisu'] ?? 'short_term') as MemoryKind;
    switch (action) {
      case 'dodaj': next = true; selectedId = null; renderList(); renderDetail(); root.querySelector<HTMLElement>('#tresc-nowy')?.focus(); break;
      case 'wstecz': next = false; selectedId = null; renderList(); renderDetail(); break;
      case 'ponow': void searchOrBrowse(); break;
      case 'zapisz-nowy': {
        const text = content();
        if (!contentValid()) break;
        void app.client.memorySave({ kind: kindFromForm(), text: text, source: 'user' }).then((w) => {
          entries = [w, ...entries]; selectedId = w.id; next = false; app.toast(T.wasSaved); renderList(); renderDetail();
        }).catch((e) => showError(e, T.saveError));
        break;
      }
      case 'zapisz': {
        const w = selected();
        const text = content();
        if (!w || !contentValid()) break;
        void app.client.memoryChange(w.id, { text: text, kind: kindFromForm() }).then((n) => {
          entries = entries.map((x) => (x.id === n.id ? { ...x, ...n } : x)); app.toast(T.changesSaved); renderList(); renderDetail();
        }).catch((e) => showError(e, T.changesError));
        break;
      }
      case 'usun': {
        const slot = root.querySelector<HTMLElement>('#dialog-miejsce');
        if (slot) slot.innerHTML = `<div class="app-dialog too-szklo" role="alertdialog" aria-labelledby="dialog-tytul"><h3 id="dialog-tytul">${esc(T.removeTitle)}</h3><p>${esc(t(T.removeDescription, { n: LIMIT_UNDO_S }))}</p><div class="app-przyciski"><button class="too-btn app-usun-tak" type="button" data-akcja="usun-tak" style="flex:1">${esc(TEXT.general.remove)}</button><button class="too-btn too-btn--wtorny" type="button" data-akcja="usun-nie" style="flex:1">${esc(TEXT.general.cancel)}</button></div></div>`;
        break;
      }
      case 'usun-nie': { const m = root.querySelector<HTMLElement>('#dialog-miejsce'); if (m) m.innerHTML = ''; break; }
      case 'usun-tak': {
        const w = selected();
        if (!w) break;
        void app.client.memoryRemove(w.id).then((result) => {
          entries = entries.filter((x) => x.id !== w.id); selectedId = null; renderList(); renderDetail();
          if (typeof result.undoAuditId === 'number') showUndo(w.id, result.undoAuditId);
        }).catch((e) => showError(e, T.errorDeletion));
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
  const hash = (z: KeyboardEvent): void => { if ((z.ctrlKey || z.metaKey) && z.key.toLowerCase() === 'k') { z.preventDefault(); searchField.focus(); } };
  document.addEventListener('keydown', hash);

  renderDetail();
  void loadBrowse();
  return () => { active = false; window.clearTimeout(delay); window.clearInterval(undoCounter); document.removeEventListener('keydown', hash); };
}
