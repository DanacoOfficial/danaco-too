// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Dziennik działań (makieta too-12): oś czasu (telefon) i tabela (komputer) z wpisami audytu rdzenia (GET /api/audit), cofnięcie, eksport CSV.
import type { AuditEntry } from '@danaco-too/contract';
import { TEXT } from '../text/pl.ts';
import { relativeTime, shortDate, esc, icon, badge, emptyState, skeletonState } from './html.ts';
import { errorMessageFrom, titleZError } from './text-html.ts';
import type { App } from './types.ts';

type Filter = 'wszystko' | 'cofniecie' | 'bledy';

const T = TEXT.log;
const ICONS: Record<string, string> = {
  'chat.message': 'rozmowa', 'conversation.create': 'rozmowa', 'memory.write': 'pamiec', 'memory.update': 'pamiec', 'memory.delete': 'pamiec',
  'memory.delete_hard': 'kosz', 'device.register': 'przegladarka', 'device.revoke': 'tarcza', 'queue.approve': 'ok', 'queue.reject': 'zamknij',
  'agents.start': 'agent', 'agents.stop': 'stop', 'autonomy.update': 'decyzja', 'access.add': 'klodka', 'access.revoke': 'klodka',
  'access.check': 'klodka', 'credential.use': 'klodka', 'mail.sync': 'wiadomosc', 'mail.draft': 'edytuj', 'audit.undo': 'start',
};

export function activityDescription(action: string): { description: string; icon: string } {
  const description = (T.czynnosci as Record<string, string>)[action];
  return description ? { description, icon: ICONS[action] ?? 'dziennik' } : { description: action, icon: 'dziennik' };
}

/** Poziom wpisu w języku użytkownika (odczyt, zmiana, krytyczne). */
export function levelName(level: string): string {
  return (T.levels as Record<string, string>)[level] ?? level;
}

export function isError(w: AuditEntry): boolean {
  return w.result !== 'ok' && w.result !== 'success';
}

export function filterItems(entries: AuditEntry[], filter: Filter): AuditEntry[] {
  if (filter === 'cofniecie') return entries.filter((w) => w.undoable);
  if (filter === 'bledy') return entries.filter(isError);
  return entries;
}

export function logCsv(entries: AuditEntry[]): string {
  const cell = (v: unknown): string => {
    let s = String(v ?? '');
    // Ochrona przed wstrzyknięciem formuł (CSV injection): komórka zaczynająca się od = + - @ (także po cudzysłowie/tabulatorze)
    // dostaje prefiks apostrofu, więc arkusz potraktuje ją jako tekst, a nie formułę.
    if (/^[=+\-@\t\r]/.test(s) || /^["']?[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return ['id,czas,aktor,czynnosc,poziom,wynik', ...entries.map((w) => [w.id, w.ts, w.actor, w.action, w.level, w.result].map(cell).join(','))].join('\n');
}

function akcjaUndo(w: AuditEntry): string {
  if (w.undoable) return `<button class="app-action" type="button" data-cofnij="${w.id}">${esc(T.undo)}</button>`;
  return `<span class="app-action app-action--missing">${esc(T.withoutUndo)}</span>`;
}

/** Kto wykonał działanie, w języku użytkownika: to urządzenie, inne urządzenie, system, asystent, agent. */
export function nazwaAktora(aktor: string, currentDevice?: string): string {
  const A = T.actors;
  if (aktor === 'system') return A.system;
  if (aktor.startsWith('device:')) return aktor.slice(7) === currentDevice ? A.toDevice : A.otherDevice;
  if (aktor.startsWith('agent')) return A.agent;
  if (aktor === 'model' || aktor === 'assistant' || aktor === 'too') return A.assistant;
  return aktor;
}

/** Zapis techniczny wpisu (czynność, wykonawca, wynik) — w dymku podpowiedzi wiersza. */
function technicalRecord(w: AuditEntry): string {
  return `${w.action} · ${w.actor} · ${w.result}`;
}

function pozycjaOsi(w: AuditEntry, device?: string): string {
  const n = activityDescription(w.action);
  return `<div class="too-os-time__poz" data-wpis="${w.id}" data-czynnosc="${esc(w.action)}" title="${esc(technicalRecord(w))}"><span class="too-os-time__time">${esc(relativeTime(w.ts))}</span>
    <span class="too-os-time__dot ${isError(w) ? 'too-os-czasu__kropka--blad' : 'too-os-czasu__kropka--ok'}">${icon(n.icon, true)}</span>
    <div><div class="app-dz__title">${esc(n.description)}${akcjaUndo(w)}</div><div class="too-list__description too-dz">${esc(nazwaAktora(w.actor, device))} · ${esc(isError(w) ? T.error : T.ready)}</div></div></div>`;
}

function wierszTabeli(w: AuditEntry, device?: string): string {
  const n = activityDescription(w.action);
  return `<tr data-wpis="${w.id}" data-czynnosc="${esc(w.action)}" title="${esc(technicalRecord(w))}"><td class="too-mono">${esc(shortDate(w.ts))}</td><td>${esc(n.description)}</td><td class="too-dz">${esc(nazwaAktora(w.actor, device))}</td><td>${esc(levelName(w.level))}</td>
    <td>${isError(w) ? badge('blad', T.error) : badge('ok', T.ready)}</td><td>${akcjaUndo(w)}</td></tr>`;
}

export function mountLog(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-appScreen-head"><h2>${esc(T.title)}</h2><div class="too-appScreen-head__end">
      <button class="too-btn too-btn--wtorny too-btn--small" type="button" data-akcja="csv">${icon('plik', true)}${esc(T.exportData)}</button>
      <button class="too-btn too-btn--quiet too-btn--small" type="button" data-akcja="refresh" aria-label="${esc(T.refreshAria)}">${esc(TEXT.general.refresh)}</button></div></div>
    <div class="app-content">
      <div class="too-tabs" role="group" aria-label="${esc(T.filterAria)}">
        <button type="button" data-filtr="everything" aria-pressed="true">${esc(T.all)}</button>
        <button type="button" data-filtr="undo" aria-pressed="false">${esc(T.doUndo)}</button>
        <button type="button" data-filtr="errors" aria-pressed="false">${esc(T.errors)}</button></div>
      <div id="content" aria-live="polite" aria-busy="true"></div></div>`;
  const content = root.querySelector<HTMLElement>('#zawartosc')!;
  let active = true;
  let entries: AuditEntry[] = [];
  let filter: Filter = 'wszystko';

  function render(): void {
    const list = filterItems(entries, filter);
    const empty = entries.length === 0 ? T.empty : T.emptyFilter;
    content.innerHTML = list.length === 0
      ? emptyState('dziennik', empty.title, empty.description)
      : `<div class="app-dz-os too-os-time too-sequence">${list.map((w) => pozycjaOsi(w, app.identity?.deviceId)).join('')}</div>
         <div class="too-tab app-dz-table" style="padding:4px 8px"><table class="app-table"><thead><tr><th>${esc(T.columns.time)}</th><th>${esc(T.columns.czynnosc)}</th><th>${esc(T.columns.source)}</th><th>${esc(T.columns.level)}</th><th>${esc(T.columns.state)}</th><th></th></tr></thead><tbody>${list.map((w) => wierszTabeli(w, app.identity?.deviceId)).join('')}</tbody></table></div>`;
  }

  async function load(): Promise<void> {
    content.setAttribute('aria-busy', 'true');
    content.innerHTML = skeletonState();
    try {
      entries = (await app.client.audit(100)).items;
      if (!active) return;
      render();
    } catch (error) {
      if (!active) return;
      content.innerHTML = errorMessageFrom(error, T.loadError, 'odswiez');
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const filtrEl = target.closest<HTMLElement>('[data-filtr]');
    if (filtrEl) {
      filter = filtrEl.dataset['filtr'] as Filter;
      for (const b of root.querySelectorAll<HTMLElement>('[data-filtr]')) b.setAttribute('aria-pressed', String(b === filtrEl));
      render();
      return;
    }
    const undo = target.closest<HTMLElement>('[data-cofnij]');
    if (undo) {
      undo.setAttribute('disabled', '');
      void app.client.undo(Number(undo.dataset['cofnij']))
        .then(() => { app.toast(T.undone); return load(); })
        .catch((e) => { undo.removeAttribute('disabled'); app.toast(titleZError(e, T.undoError), 'blad'); });
      return;
    }
    const action = target.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    if (action === 'odswiez') void load();
    if (action === 'csv') {
      const url = URL.createObjectURL(new Blob([`﻿${logCsv(filterItems(entries, filter))}`], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'dziennik-too.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
  });
  // Kontrakt nie eksponuje zdarzeń „audit.entry”/„memory.changed” do klienta — dziennik odświeża się ręcznie (przycisk).
  void load();
  return () => { active = false; };
}
