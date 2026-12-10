// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-logs.ts
// Responsibility:   Implements screen-logs.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Dziennik działań (makieta too-12): oś czasu (telefon) i tabela (komputer) z wpisami audytu rdzenia (GET /api/audit), cofnięcie, eksport CSV.
import type { AuditEntry } from '@danaco-too/contract';
import { TEXT } from '../text/pl.ts';
import { relativeTime, shortDate, escapeHtml, icon, badge, emptyState, skeletonState } from './html.ts';
import { errorMessageFrom, titleFromError } from './text-html.ts';
import type { App } from './types.ts';

type Filter = 'all' | 'undo' | 'errors';

const T = TEXT.log;
const ICONS: Record<string, string> = {
  'chat.message': 'conversation', 'conversation.create': 'conversation', 'memory.write': 'memory', 'memory.update': 'memory', 'memory.delete': 'memory',
  'memory.delete_hard': 'trash', 'device.register': 'browser', 'device.revoke': 'shield', 'queue.approve': 'ok', 'queue.reject': 'close',
  'agents.start': 'agent', 'agents.stop': 'stop', 'autonomy.update': 'decision', 'access.add': 'padlock', 'access.revoke': 'padlock',
  'access.check': 'padlock', 'credential.use': 'padlock', 'mail.sync': 'message', 'mail.draft': 'edit', 'audit.undo': 'start',
};

export function activityDescription(action: string): { description: string; icon: string } {
  const description = (T.actions as Record<string, string>)[action];
  return description ? { description, icon: ICONS[action] ?? 'log' } : { description: action, icon: 'log' };
}

/** Funkcja zwraca poziom wpisu w języku użytkownika (odczyt, zmiana, krytyczne). */
export function levelName(level: string): string {
  return (T.levels as Record<string, string>)[level] ?? level;
}

export function isError(w: AuditEntry): boolean {
  return w.result !== 'ok' && w.result !== 'success';
}

export function filterItems(entries: AuditEntry[], filter: Filter): AuditEntry[] {
  if (filter === 'undo') return entries.filter((w) => w.undoable);
  if (filter === 'errors') return entries.filter(isError);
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
  return ['id,time,actor,action,level,result', ...entries.map((w) => [w.id, w.ts, w.actor, w.action, w.level, w.result].map(cell).join(','))].join('\n');
}

function undoAction(w: AuditEntry): string {
  if (w.undoable) return `<button class="app-action" type="button" data-undo="${w.id}">${escapeHtml(T.undo)}</button>`;
  return `<span class="app-action app-action--none">${escapeHtml(T.withoutUndo)}</span>`;
}

/** Kto wykonał działanie, w języku użytkownika: to urządzenie, inne urządzenie, system, asystent, agent. */
export function actorName(actor: string, currentDevice?: string): string {
  const A = T.actors;
  if (actor === 'system') return A.system;
  if (actor.startsWith('device:')) return actor.slice(7) === currentDevice ? A.thisDevice : A.otherDevice;
  if (actor.startsWith('agent')) return A.agent;
  if (actor === 'model' || actor === 'assistant' || actor === 'too') return A.assistant;
  return actor;
}

/** Zapis techniczny wpisu (czynność, wykonawca, wynik) — w dymku podpowiedzi wiersza. */
function technicalRecord(w: AuditEntry): string {
  return `${w.action} · ${w.actor} · ${w.result}`;
}

function axisPosition(w: AuditEntry, device?: string): string {
  const n = activityDescription(w.action);
  return `<div class="too-timeline__item" data-entry="${w.id}" data-audit-action="${escapeHtml(w.action)}" title="${escapeHtml(technicalRecord(w))}"><span class="too-timeline__time">${escapeHtml(relativeTime(w.ts))}</span>
    <span class="too-timeline__dot ${isError(w) ? 'too-timeline__dot--error' : 'too-timeline__dot--ok'}">${icon(n.icon, true)}</span>
    <div><div class="app-log__title">${escapeHtml(n.description)}${undoAction(w)}</div><div class="too-list__description too-log">${escapeHtml(actorName(w.actor, device))} · ${escapeHtml(isError(w) ? T.error : T.ready)}</div></div></div>`;
}

function tableRow(w: AuditEntry, device?: string): string {
  const n = activityDescription(w.action);
  return `<tr data-entry="${w.id}" data-audit-action="${escapeHtml(w.action)}" title="${escapeHtml(technicalRecord(w))}"><td class="too-mono">${escapeHtml(shortDate(w.ts))}</td><td>${escapeHtml(n.description)}</td><td class="too-log">${escapeHtml(actorName(w.actor, device))}</td><td>${escapeHtml(levelName(w.level))}</td>
    <td>${isError(w) ? badge('error', T.error) : badge('ok', T.ready)}</td><td>${undoAction(w)}</td></tr>`;
}

export function mountLog(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-screen-head"><h2>${escapeHtml(T.title)}</h2><div class="too-screen-head__end">
      <button class="too-btn too-btn--secondary too-btn--small" type="button" data-action="csv">${icon('file', true)}${escapeHtml(T.exportData)}</button>
      <button class="too-btn too-btn--quiet too-btn--small" type="button" data-action="refresh" aria-label="${escapeHtml(T.refreshAria)}">${escapeHtml(TEXT.general.refresh)}</button></div></div>
    <div class="app-content">
      <div class="too-tabs" role="group" aria-label="${escapeHtml(T.filterAria)}">
        <button type="button" data-filter="all" aria-pressed="true">${escapeHtml(T.all)}</button>
        <button type="button" data-filter="undo" aria-pressed="false">${escapeHtml(T.toUndo)}</button>
        <button type="button" data-filter="errors" aria-pressed="false">${escapeHtml(T.errors)}</button></div>
      <div id="content" aria-live="polite" aria-busy="true"></div></div>`;
  const content = root.querySelector<HTMLElement>('#content')!;
  let active = true;
  let entries: AuditEntry[] = [];
  let filter: Filter = 'all';

  function render(): void {
    const list = filterItems(entries, filter);
    const empty = entries.length === 0 ? T.empty : T.emptyFilter;
    content.innerHTML = list.length === 0
      ? emptyState('log', empty.title, empty.description)
      : `<div class="app-log-timeline too-timeline too-sequence">${list.map((w) => axisPosition(w, app.identity?.deviceId)).join('')}</div>
         <div class="too-card app-log-table" style="padding:4px 8px"><table class="app-table"><thead><tr><th>${escapeHtml(T.columns.time)}</th><th>${escapeHtml(T.columns.action)}</th><th>${escapeHtml(T.columns.source)}</th><th>${escapeHtml(T.columns.level)}</th><th>${escapeHtml(T.columns.state)}</th><th></th></tr></thead><tbody>${list.map((w) => tableRow(w, app.identity?.deviceId)).join('')}</tbody></table></div>`;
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
      content.innerHTML = errorMessageFrom(error, T.loadError, 'refresh');
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const filterElement = target.closest<HTMLElement>('[data-filter]');
    if (filterElement) {
      filter = filterElement.dataset['filter'] as Filter;
      for (const b of root.querySelectorAll<HTMLElement>('[data-filter]')) b.setAttribute('aria-pressed', String(b === filterElement));
      render();
      return;
    }
    const undo = target.closest<HTMLElement>('[data-undo]');
    if (undo) {
      undo.setAttribute('disabled', '');
      void app.client.undo(Number(undo.dataset['undo']))
        .then(() => { app.toast(T.undone); return load(); })
        .catch((e) => { undo.removeAttribute('disabled'); app.toast(titleFromError(e, T.undoError), 'error'); });
      return;
    }
    const action = target.closest<HTMLElement>('[data-action]')?.dataset['action'];
    if (action === 'refresh') void load();
    if (action === 'csv') {
      const url = URL.createObjectURL(new Blob([`﻿${logCsv(filterItems(entries, filter))}`], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'log-too.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
  });
  // Kontrakt nie eksponuje zdarzeń „audit.entry”/„memory.changed” do klienta — dziennik odświeża się ręcznie (przycisk).
  void load();
  return () => { active = false; };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
