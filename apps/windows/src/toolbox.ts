// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Przybornik krawędzi: uchwyt przy krawędzi ekranu (tryb „schowany”), wysuwany po najechaniu kursorem albo skrótem
// Ctrl+Alt+P do paska z szybkimi działaniami (Mów, Pomocnik, Okno, Ustawienia) i chowany po odejściu kursora.
// Ustawienia: krawędź, monitor, rezerwacja miejsca (AppBar). Położenie, animację i AppBar prowadzi Rust (toolbox.rs).
import './styles.css';
import { TEXT } from '../../web/src/text/pl.ts';
import { loadTheme } from '../../web/src/ui/theme.ts';

// motyw okna głównego (wspólny localStorage — okna pomocnicze na tym samym schemacie https)
const applyTheme = (): void => document.documentElement.setAttribute('data-theme', loadTheme());
applyTheme();
window.addEventListener('storage', applyTheme);
import { el } from './lib/dom';
import { call } from './lib/bridge';
import { edgeLabel, EDGES, hideDelay, type Edge, type ToolboxState, type ToolboxMode } from './lib/toolbox';

const P = TEXT.deviceFeatures.toolbox;
const root = document.getElementById('too-aplikacja')!;
let state: ToolboxState | null = null;
let hideClock: number | undefined;

function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'too-ik');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/too-icons.svg#i-${name}`);
  svg.append(use);
  return svg;
}

const mode = (t: ToolboxMode): void => void call('przybornik_tryb', { mode: t });
const set = (change: Partial<Pick<ToolboxState, 'wlaczony' | 'krawedz' | 'monitor' | 'rezerwuj'>>): void => void call('przybornik_ustaw', change);

function button(id: string, iconName: string, label: string, description: string, action: () => void): HTMLButtonElement {
  const b = el('button', { class: 'too-przybornik__akcja', type: 'button', title: description, 'aria-label': description, 'data-testid': `przybornik-${id}` }, icon(iconName), el('span', {}, label));
  b.addEventListener('click', action);
  return b;
}

function renderHandle(s: ToolboxState): void {
  const handle = el('button', { class: 'too-uchwyt', type: 'button', 'aria-label': P.handle, title: `${P.handle} (Ctrl+Alt+P)`, 'data-testid': 'przybornik-uchwyt' });
  handle.addEventListener('click', () => mode('wysuniety'));
  root.replaceChildren(el('div', { class: `too-przybornik too-przybornik--schowany too-przybornik--${s.edge}` }, handle));
}

function renderBar(s: ToolboxState): void {
  const actions = [
    button('mow', 'mikrofon', P.mow, `${TEXT.deviceFeatures.voice.button} (Ctrl+Alt+M)`, () => void call('otworz_pomocnika_glos')),
    button('pomocnik', 'kursor', P.helper, 'Pomocnik przy kursorze z zaznaczonym tekstem (Ctrl+Spacja)', () => void call('otworz_pomocnika')),
    button('okno', 'monitor', P.appWindow, 'Otwórz okno główne (Ctrl+Alt+Spacja)', () => void call('otworz_okno_glowne')),
    button('ustawienia', 'ustawienia', '', P.settings, () => mode('ustawienia')),
  ];
  if (!s.reserve) actions.push(button('schowaj', 'w-dol', '', P.hide, () => mode('schowany')));
  root.replaceChildren(el('div', {
    class: `too-przybornik too-przybornik--wysuniety too-przybornik--${s.edge}`, role: 'toolbar', 'aria-label': P.name, 'data-testid': 'przybornik',
  }, el('img', { class: 'too-przybornik__znak', src: '/logo/too-symbol.svg', alt: '', width: '24', height: '24' }), ...actions));
}

function renderSettings(s: ToolboxState): void {
  const edges = el('fieldset', { class: 'too-przybornik__grupa' }, el('legend', {}, P.edge),
    ...EDGES.map((k) => {
      const choice = el('input', { type: 'radio', name: 'krawedz', value: k, checked: s.edge === k, 'data-testid': `krawedz-${k}` });
      choice.addEventListener('change', () => set({ edge: k as Edge }));
      return el('label', { class: 'too-przybornik__wybor' }, choice, edgeLabel(k));
    }));
  const monitor = el('select', { id: 'przybornik-monitor', 'data-testid': 'przybornik-monitor' },
    ...s.monitors.map((m) => el('option', { value: m.name, selected: m.name === s.monitor || (!s.monitor && m.label.includes('(')) }, m.label)));
  monitor.addEventListener('change', () => set({ monitor: monitor.value }));
  const reserve = el('input', { type: 'checkbox', id: 'przybornik-rezerwuj', checked: s.reserve, disabled: !s.reservationAvailable, 'data-testid': 'przybornik-rezerwuj' });
  reserve.addEventListener('change', () => set({ reserve: reserve.checked }));
  const ready = el('button', { class: 'too-przycisk too-przycisk--maly too-przycisk--glowny', type: 'button' }, P.hide);
  ready.addEventListener('click', () => mode(s.reserve ? 'wysuniety' : 'schowany'));
  const disable = el('button', { class: 'too-przycisk too-przycisk--maly', type: 'button', 'data-testid': 'przybornik-wylacz' }, P.closeAction);
  disable.addEventListener('click', () => set({ enabled: false }));
  root.replaceChildren(el('div', { class: `too-przybornik too-przybornik--ustawienia too-przybornik--${s.edge}`, 'data-testid': 'przybornik-ustawienia' },
    el('h1', { class: 'too-przybornik__tytul' }, P.settings),
    edges,
    el('div', { class: 'too-przybornik__grupa' }, el('label', { for: 'przybornik-monitor' }, P.monitor), monitor),
    el('div', { class: 'too-przybornik__grupa' },
      el('label', { class: 'too-przybornik__wybor' }, reserve, P.reserve),
      el('p', { class: 'too-przybornik__opis' }, P.reserveDescription)),
    el('div', { class: 'too-przybornik__dol' }, disable, ready)));
  root.querySelector<HTMLInputElement>('input[name=krawedz]:checked')?.focus();
}

function render(s: ToolboxState): void {
  state = s;
  document.documentElement.dataset['krawedz'] = s.edge;
  if (s.mode === 'ustawienia') renderSettings(s);
  else if (s.mode === 'wysuniety') renderBar(s);
  else renderHandle(s);
}

// Najechanie kursorem wysuwa, odejście chowa (z opóźnieniem — kursor może wrócić); przy rezerwacji miejsca pasek zostaje.
document.addEventListener('mouseenter', () => {
  window.clearTimeout(hideClock);
  if (state?.mode === 'schowany') mode('wysuniety');
});
document.addEventListener('mouseleave', () => {
  window.clearTimeout(hideClock);
  const ms = state ? hideDelay(state) : null;
  if (ms !== null) hideClock = window.setTimeout(() => mode('schowany'), ms);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state && state.mode !== 'schowany' && !state.reserve) mode('schowany');
});

void import('@tauri-apps/api/event').then((m) => m.listen<ToolboxState>('przybornik:tryb', (e) => render(e.payload)));
void call<ToolboxState>('przybornik_stan').then(render);
