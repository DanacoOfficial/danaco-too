// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/toolbox.ts
// Responsibility:   Implements toolbox.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Przybornik krawędzi: uchwyt przy krawędzi ekranu (tryb „schowany”), wysuwany po najechaniu kursorem albo skrótem
// Ctrl+Alt+P do paska z szybkimi działaniami (Mów, Program, Okno, Ustawienia) i chowany po odejściu kursora.
// Ustawienia: krawędź, monitor, rezerwacja miejsca (AppBar). Położenie, animację i AppBar prowadzi Rust (toolbox.rs).
import './styles.css';
import { TEXT } from '../../web/src/text/pl.ts';
import { loadTheme } from '../../web/src/ui/theme.ts';

// Funkcja stosuje motyw okna głównego (wspólny localStorage — okna pomocnicze na tym samym schemacie https).
const applyTheme = (): void => document.documentElement.setAttribute('data-theme', loadTheme());
applyTheme();
window.addEventListener('storage', applyTheme);
import { el } from './lib/dom';
import { call } from './lib/tauri-call';
import { edgeLabel, EDGES, hideDelay, type Edge, type ToolboxState, type ToolboxMode } from './lib/toolbox';

const P = TEXT.deviceFeatures.toolbox;
const root = document.getElementById('too-app')!;
let state: ToolboxState | null = null;
let hideClock: number | undefined;

function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'too-icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/too-icons.svg#i-${name}`);
  svg.append(use);
  return svg;
}

const mode = (t: ToolboxMode): void => void call('set_toolbox_mode', { mode: t });
const set = (change: Partial<Pick<ToolboxState, 'enabled' | 'edge' | 'monitor' | 'reserve'>>): void => void call('configure_toolbox', change);

function button(id: string, iconName: string, label: string, description: string, action: () => void): HTMLButtonElement {
  const b = el('button', { class: 'too-toolbox__action', type: 'button', title: description, 'aria-label': description, 'data-testid': `toolbox-${id}` }, icon(iconName), el('span', {}, label));
  b.addEventListener('click', action);
  return b;
}

function renderHandle(s: ToolboxState): void {
  const handle = el('button', { class: 'too-handle', type: 'button', 'aria-label': P.handle, title: `${P.handle} (Ctrl+Alt+P)`, 'data-testid': 'toolbox-handle' });
  handle.addEventListener('click', () => mode('extended'));
  root.replaceChildren(el('div', { class: `too-toolbox too-toolbox--hidden too-toolbox--${s.edge}` }, handle));
}

function renderBar(s: ToolboxState): void {
  const actions = [
    button('speak', 'microphone', P.speak, `${TEXT.deviceFeatures.voice.button} (Ctrl+Alt+M)`, () => void call('open_helper_voice')),
    button('helper', 'cursor', P.helper, 'Pomocnik przy kursorze z zaznaczonym tekstem (Ctrl+Spacja)', () => void call('open_helper')),
    button('window', 'monitor', P.window, 'Otwórz okno główne (Ctrl+Alt+Spacja)', () => void call('open_main_window')),
    button('settings', 'settings', '', P.settings, () => mode('settings')),
  ];
  if (!s.reserve) actions.push(button('hide', 'down', '', P.hide, () => mode('hidden')));
  root.replaceChildren(el('div', {
    class: `too-toolbox too-toolbox--extended too-toolbox--${s.edge}`, role: 'toolbar', 'aria-label': P.name, 'data-testid': 'toolbox',
  }, el('img', { class: 'too-toolbox__mark', src: '/logo/too-symbol.svg', alt: '', width: '24', height: '24' }), ...actions));
}

function renderSettings(s: ToolboxState): void {
  const edges = el('fieldset', { class: 'too-toolbox__group' }, el('legend', {}, P.edge),
    ...EDGES.map((k) => {
      const choice = el('input', { type: 'radio', name: 'edge', value: k, checked: s.edge === k, 'data-testid': `edge-${k}` });
      choice.addEventListener('change', () => set({ edge: k as Edge }));
      return el('label', { class: 'too-toolbox__choice' }, choice, edgeLabel(k));
    }));
  const monitor = el('select', { id: 'toolbox-monitor', 'data-testid': 'toolbox-monitor' },
    ...s.monitors.map((m) => el('option', { value: m.name, selected: m.name === s.monitor || (!s.monitor && m.label.includes('(')) }, m.label)));
  monitor.addEventListener('change', () => set({ monitor: monitor.value }));
  const reserve = el('input', { type: 'checkbox', id: 'toolbox-reserve', checked: s.reserve, disabled: !s.reservationAvailable, 'data-testid': 'toolbox-reserve' });
  reserve.addEventListener('change', () => set({ reserve: reserve.checked }));
  const ready = el('button', { class: 'too-button too-button--small too-button--main', type: 'button' }, P.hide);
  ready.addEventListener('click', () => mode(s.reserve ? 'extended' : 'hidden'));
  const disable = el('button', { class: 'too-button too-button--small', type: 'button', 'data-testid': 'toolbox-disable' }, P.closeAction);
  disable.addEventListener('click', () => set({ enabled: false }));
  root.replaceChildren(el('div', { class: `too-toolbox too-toolbox--settings too-toolbox--${s.edge}`, 'data-testid': 'toolbox-settings' },
    el('h1', { class: 'too-toolbox__title' }, P.settings),
    edges,
    el('div', { class: 'too-toolbox__group' }, el('label', { for: 'toolbox-monitor' }, P.monitor), monitor),
    el('div', { class: 'too-toolbox__group' },
      el('label', { class: 'too-toolbox__choice' }, reserve, P.reserve),
      el('p', { class: 'too-toolbox__description' }, P.reserveDescription)),
    el('div', { class: 'too-toolbox__bottom' }, disable, ready)));
  root.querySelector<HTMLInputElement>('input[name=edge]:checked')?.focus();
}

function render(s: ToolboxState): void {
  state = s;
  document.documentElement.dataset['edge'] = s.edge;
  if (s.mode === 'settings') renderSettings(s);
  else if (s.mode === 'extended') renderBar(s);
  else renderHandle(s);
}

// Najechanie kursorem wysuwa, odejście chowa (z opóźnieniem — kursor może wrócić); przy rezerwacji miejsca pasek zostaje.
document.addEventListener('mouseenter', () => {
  window.clearTimeout(hideClock);
  if (state?.mode === 'hidden') mode('extended');
});
document.addEventListener('mouseleave', () => {
  window.clearTimeout(hideClock);
  const ms = state ? hideDelay(state) : null;
  if (ms !== null) hideClock = window.setTimeout(() => mode('hidden'), ms);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state && state.mode !== 'hidden' && !state.reserve) mode('hidden');
});

void import('@tauri-apps/api/event').then((m) => m.listen<ToolboxState>('toolbox:mode', (e) => render(e.payload)));
void call<ToolboxState>('get_toolbox_state').then(render);

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
