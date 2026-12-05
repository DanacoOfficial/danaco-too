// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-settings.ts
// Responsibility:   Implements screen-settings.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Ustawienia (makieta too-11): grupy w pasku bocznym — Wygląd, Autonomia, Dostępy, Urządzenia. Dostępy: screen-credential-store.ts. Teksty: TEKST.ustawienia.
import type { AutonomyList, DeviceInfo } from '@danaco-too/contract';
import { fingerprint } from '../core/signature.ts';
import { t, TEXT } from '../text/pl.ts';
import { detailsBlock, errorMessageFrom, titleFromError } from './text-html.ts';
import { mountAccesses } from './screen-credential-store.ts';
import { relativeTime, escapeHtml, icon, badge, skeletonState } from './html.ts';
import { setReduceMotion, setTextSize, setChoice, loadReduceMotion, loadTextSize, loadChoice, type ThemeChoice } from './theme.ts';
import type { App } from './types.ts';

const U = TEXT.settings;
const GROUPS = [
  { key: 'appearance', name: U.groups.appearance.name, icon: 'moon', description: U.groups.appearance.description },
  { key: 'autonomy', name: U.groups.autonomy.name, icon: 'decision', description: U.groups.autonomy.description },
  { key: 'accesses', name: U.groups.accesses.name, icon: 'padlock', description: U.groups.accesses.description },
  { key: 'devices', name: U.groups.devices.name, icon: 'phone', description: U.groups.devices.description },
] as const;
type Group = (typeof GROUPS)[number]['key'];

const LEVELS = U.autonomy.levels.map((p, level) => ({ level, name: p.name, description: p.description }));

const THEMES: { choice: ThemeChoice; name: string; background: string; line: string }[] = [
  { choice: 'light', name: U.appearance.themes.light, background: '#F9FAFE', line: '#E0E3EC' },
  { choice: 'dark', name: U.appearance.themes.dark, background: '#0D0F17', line: '#292C37' },
  { choice: 'system', name: U.appearance.themes.system, background: 'linear-gradient(90deg,#F9FAFE 50%,#0D0F17 50%)', line: '#9A9EA9' },
];

export function groupFromSubpath(subpath: string): Group {
  const k = subpath.split('/')[0];
  return (GROUPS.find((g) => g.key === k)?.key ?? 'appearance') as Group;
}

/** Grupa radiowa (WAI-ARIA): indeks opcji po klawiszu z zawijaniem; `null`, gdy klawisz nie porusza fokusu. */
export function indexByKey(keyName: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (keyName) {
    case 'ArrowRight': case 'ArrowDown': return (current + 1) % count;
    case 'ArrowLeft': case 'ArrowUp': return (current - 1 + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

export function mountSettings(app: App, root: HTMLElement, subpath = ''): () => void {
  const group = groupFromSubpath(subpath);
  root.innerHTML = `
    <div class="too-screen-head"><h2>${escapeHtml(U.title)}</h2></div>
    <div class="app-settings">
      <nav class="app-settings__nav" aria-label="${escapeHtml(U.groupsAria)}">${GROUPS.map((g) =>
        `<a class="too-side__item" href="#/settings/${g.key}"${g.key === group ? ' aria-current="page"' : ''}>${icon(g.icon)}${escapeHtml(g.name)}</a>`).join('')}</nav>
      <div class="app-settings__content app-content" id="group" aria-live="polite"></div>
    </div>`;
  const container = root.querySelector<HTMLElement>('#group')!;
  let active = true;
  let unmountChild: (() => void) | undefined;

  const full = (): boolean => app.identity?.level === 'full';

  // Ta sekcja dotyczy tematu: Wygląd.
  function renderAppearance(): void {
    const choice = loadChoice();
    container.innerHTML = `
      <h3 class="app-settings__title">${escapeHtml(U.appearance.title)}</h3>
      <div><div class="too-eyebrow" style="margin-bottom:8px">${escapeHtml(U.appearance.theme)}</div>
        <div class="app-themes" role="radiogroup" aria-label="${escapeHtml(U.appearance.theme)}">${THEMES.map((m) => `
          <button type="button" class="app-theme" role="radio" aria-checked="${m.choice === choice}" data-theme-choice="${m.choice}" tabindex="${m.choice === choice ? 0 : -1}">
            <span class="app-theme__mini" style="background:${m.background}"><i style="background:${m.line};width:60%"></i><i style="background:#754DF7;width:40%;margin-left:auto"></i><i style="background:${m.line};width:70%"></i></span>${escapeHtml(m.name)}</button>`).join('')}</div></div>
      <div class="too-card app-card-small">
        <div class="too-row-settings"><div class="too-row-settings__text"><div class="too-list__title">${escapeHtml(U.appearance.textSize)}</div><div class="too-list__description">${escapeHtml(U.appearance.sizeDescription)}</div></div>
          <input class="app-slider" id="size-text" type="range" min="100" max="200" step="10" value="${loadTextSize()}" aria-label="${escapeHtml(U.appearance.textSize)}" style="width:200px"></div>
        <div class="too-row-settings"><div class="too-row-settings__text"><div class="too-list__title">${escapeHtml(U.appearance.reduceMotion)}</div><div class="too-list__description">${escapeHtml(U.appearance.reduceMotionDescription)}</div></div>
          <button class="too-switch" type="button" role="switch" aria-checked="${loadReduceMotion()}" aria-label="${escapeHtml(U.appearance.reduceMotion)}" data-action="motion"></button></div>
      </div>`;
  }

  // Ta sekcja dotyczy tematu: Autonomia.
  function autonomyRow(u: { category: string; level: number; lockedMaxLevel: number; description: string }, fallback: boolean): string {
    const id = `aut-${u.category === '*' ? 'default' : u.category}`;
    return `<div class="app-category">
      <div class="app-category__head"><label for="${escapeHtml(id)}">${escapeHtml(fallback ? U.autonomy.defaultLevel : u.category)}</label><span>${u.lockedMaxLevel === 0 ? `${icon('padlock', true)} ${escapeHtml(U.autonomy.blocked)}` : escapeHtml(u.description)}</span></div>
      <div class="too-levels" role="group" id="${escapeHtml(id)}" aria-label="${escapeHtml(t(U.autonomy.aria, { category: fallback ? U.autonomy.defaultLevel : u.category }))}">
        ${LEVELS.map((p) => `<button type="button" data-category="${escapeHtml(u.category)}" data-level="${p.level}" aria-pressed="${u.level === p.level}" title="${escapeHtml(p.description)}"${!full() || p.level > u.lockedMaxLevel || p.level === 3 ? ' disabled' : ''}><b>${p.level}</b>${escapeHtml(p.name)}</button>`).join('')}
      </div></div>`;
  }

  async function renderAutonomy(): Promise<void> {
    container.innerHTML = `<h3 class="app-settings__title">${escapeHtml(U.autonomy.title)}</h3>
      <p class="app-meta">${escapeHtml(U.autonomy.description)}</p>
      ${full() ? '' : `<div class="too-message" role="note">${icon('info')}<div><div class="too-message__title">${escapeHtml(U.autonomy.previewOnly.title)}</div><div class="too-message__description">${escapeHtml(U.autonomy.previewOnly.description)}</div></div></div>`}
      <div id="autonomy" aria-live="polite" aria-busy="true">${skeletonState()}</div>`;
    const block = container.querySelector<HTMLElement>('#autonomy')!;
    try {
      const a: AutonomyList = await app.client.autonomy();
      if (!active || !block.isConnected) return;
      block.innerHTML = `<div class="too-card app-card-small">${autonomyRow({ category: '*', level: a.defaultLevel, lockedMaxLevel: 3, description: U.autonomy.defaultLevelDescription }, true)}${a.items.map((u) => autonomyRow(u, false)).join('')}</div>
        <p class="app-meta" style="margin-top:8px">${escapeHtml(U.autonomy.level3)}</p>`;
    } catch (error) {
      if (!active || !block.isConnected) return;
      block.innerHTML = errorMessageFrom(error, U.autonomy.loadError, 'retry-autonomy');
    }
    block.setAttribute('aria-busy', 'false');
  }

  // Ta sekcja dotyczy tematu: Urządzenia.
  async function renderDevices(): Promise<void> {
    const D = U.devices;
    const level = (p: string | undefined): string => (p ? (D.levels as Record<string, string>)[p] ?? p : TEXT.general.noData);
    container.innerHTML = `<h3 class="app-settings__title">${escapeHtml(D.title)}</h3>
      <div id="list-devices" aria-busy="true">${skeletonState()}</div>
      <div class="too-card app-card-small"><div class="too-eyebrow" style="margin-bottom:8px">${escapeHtml(D.thisDevice)}</div>
        <div class="too-row-settings"><div class="too-row-settings__text"><div class="too-list__title">${escapeHtml(D.name)}</div></div><b>${escapeHtml(app.identity?.name ?? TEXT.general.noData)}</b></div>
        <div class="too-row-settings"><div class="too-row-settings__text"><div class="too-list__title">${escapeHtml(D.access)}</div></div><b id="level-devices">${escapeHtml(level(app.identity?.level))}</b></div>
        <div class="too-row-settings"><div class="too-row-settings__text"><div class="too-list__title">${escapeHtml(D.fingerprint)}</div><div class="too-list__description">${escapeHtml(D.fingerprintDescription)}</div></div><b class="too-mono" id="fingerprint">…</b></div>
        <div style="margin-top:8px"><button class="too-btn too-btn--remove too-btn--small" type="button" data-action="forget">${icon('trash', true)}${escapeHtml(D.detach)}</button></div>
        <div class="too-glass app-dialog" id="confirmation" hidden role="alertdialog" aria-labelledby="zap-t"><h3 id="zap-t">${escapeHtml(D.detachTitle)}</h3>
          <p>${escapeHtml(D.detachDescription)}</p>
          <div class="app-buttons"><button class="too-btn app-remove-yes" type="button" data-action="forget-yes" style="flex:1">${escapeHtml(D.detachYes)}</button><button class="too-btn too-btn--secondary" type="button" data-action="forget-no" style="flex:1">${escapeHtml(TEXT.general.cancel)}</button></div></div></div>`;
    void fingerprint(app.identity?.publicKey ?? '').then((o) => { const el = container.querySelector('#fingerprint'); if (el) el.textContent = o || TEXT.general.noData; }).catch(() => undefined);
    const block = container.querySelector<HTMLElement>('#list-devices')!;
    try {
      const result = await app.client.devices();
      if (!active || !block.isConnected) return;
      const typeIcon = (d: DeviceInfo): string => (d.deviceType === 'android' ? 'phone' : d.deviceType === 'windows' ? 'monitor' : 'browser');
      block.innerHTML = `<div class="too-card app-card-list"><div class="too-list">${result.items.map((d) => `
        <div class="too-list__item"><span class="too-icon-background${d.deviceId === app.identity?.deviceId ? ' too-icon-background--too' : ''}">${icon(typeIcon(d))}</span>
          <div><div class="too-list__title">${escapeHtml(d.name)}</div><div class="too-list__description">${escapeHtml(d.revokedAt ? D.revoked : t(D.recentlyActive, { time: relativeTime(d.lastSeen ?? d.createdAt) }))} · ${escapeHtml((D.levelsLowercase as Record<string, string>)[d.level] ?? d.level)}</div></div>
          <div class="too-list__end">${d.deviceId === app.identity?.deviceId ? badge('too', D.thisBrowser) : d.revokedAt ? badge('', D.revoked) : badge('ok', D.active)}</div></div>`).join('')}</div></div>
        <p class="app-meta">${escapeHtml(D.revocationDescription)}</p>${detailsBlock(D.revocationDetails)}`;
    } catch (error) {
      if (!active || !block.isConnected) return;
      block.innerHTML = errorMessageFrom(error, D.loadError, 'retry-devices');
    }
    block.setAttribute('aria-busy', 'false');
  }

  function render(): void {
    unmountChild?.();
    unmountChild = undefined;
    switch (group) {
      case 'appearance': renderAppearance(); break;
      case 'autonomy': void renderAutonomy(); break;
      case 'accesses': unmountChild = mountAccesses(app, container); break;
      case 'devices': void renderDevices(); break;
    }
  }

  /** Funkcja wybiera motyw: aria-checked i roving tabindex (tabIndex=0 tylko wybranej opcji). */
  function chooseTheme(theme: HTMLElement): void {
    setChoice(theme.dataset['themeChoice'] as ThemeChoice);
    for (const b of root.querySelectorAll<HTMLElement>('[data-theme-choice]')) {
      const selected = b === theme;
      b.setAttribute('aria-checked', String(selected));
      b.tabIndex = selected ? 0 : -1;
    }
  }

  // Grupa radiowa motywu: strzałki przesuwają fokus i od razu wybierają (z zawijaniem), Home/End — skrajne opcje.
  root.addEventListener('keydown', (z) => {
    const themeGroup = (z.target as HTMLElement).closest('[role=radiogroup]');
    if (!themeGroup) return;
    const options = [...themeGroup.querySelectorAll<HTMLElement>('[data-theme-choice]')];
    if (options.length === 0) return;
    const current = Math.max(0, options.findIndex((o) => o === z.target || o.contains(z.target as Node)));
    const next = indexByKey(z.key, current, options.length);
    if (next === null) return;
    z.preventDefault();
    const target = options[next]!;
    chooseTheme(target);
    target.focus();
  });

  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>('[data-category]');
    if (button && !button.disabled) {
      const category = button.dataset['category']!;
      const level = Number(button.dataset['level']);
      void app.client.setAutonomy(category, level).then(() => { app.toast(U.autonomy.wasSaved); return renderAutonomy(); })
        .catch((e) => { app.toast(titleFromError(e, U.autonomy.saveError), 'error'); void renderAutonomy(); });
      return;
    }
    const theme = target.closest<HTMLElement>('[data-theme-choice]');
    if (theme) { chooseTheme(theme); return; }
    const action = target.closest<HTMLElement>('[data-action]')?.dataset['action'];
    const confirmationBox = container.querySelector<HTMLElement>('#confirmation');
    if (action === 'motion') {
      const el = target.closest<HTMLElement>('[data-action=motion]')!;
      const next = el.getAttribute('aria-checked') !== 'true';
      el.setAttribute('aria-checked', String(next));
      setReduceMotion(next);
    }
    if (action === 'forget' && confirmationBox) confirmationBox.hidden = false;
    if (action === 'forget-no' && confirmationBox) confirmationBox.hidden = true;
    if (action === 'forget-yes') void app.forgetDevice();
    if (action === 'retry-autonomy') void renderAutonomy();
    if (action === 'retry-devices') void renderDevices();
  });
  root.addEventListener('input', (z) => {
    const el = z.target as HTMLInputElement;
    if (el.id === 'size-text') setTextSize(Number(el.value));
  });

  render();
  return () => { active = false; unmountChild?.(); };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
