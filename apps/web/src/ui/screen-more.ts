// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-more.ts
// Responsibility:   Implements screen-more.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// „Więcej” (telefon — czwarta pozycja nawigacji dolnej): pozostałe moduły i ustawienia.
import { TEXT } from '../text/pl.ts';
import { icon, escapeHtml } from './html.ts';
import type { App, ScreenName } from './types.ts';

const W = TEXT.more;
const N = TEXT.navigation;
const ITEMS: { appScreen: ScreenName; name: string; description: string; icon: string; subpath?: string }[] = [
  { appScreen: 'messages', name: N.messages, description: W.messages, icon: 'message' },
  { appScreen: 'memory', name: N.memory, description: W.memory, icon: 'memory' },
  { appScreen: 'log', name: N.log, description: W.log, icon: 'log' },
  { appScreen: 'history', name: N.history, description: W.history, icon: 'conversation' },
  { appScreen: 'settings', name: TEXT.settings.groups.accesses.name, description: W.accesses, icon: 'padlock', subpath: 'accesses' },
  { appScreen: 'settings', name: N.settings, description: W.settings, icon: 'settings' },
  { appScreen: 'apps', name: N.apps, description: W.apps, icon: 'start' },
];

export function mountMore(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-screen-head"><h1>${escapeHtml(W.title)}</h1></div>
    <div class="app-content"><div class="too-card app-card-list"><div class="too-list">${ITEMS.map((p, i) => `
      <button type="button" class="too-list__item app-list-row" data-i="${i}"><span class="too-icon-background">${icon(p.icon)}</span>
        <span style="flex:1;text-align:left"><span class="too-list__title" style="display:block">${escapeHtml(p.name)}</span><span class="too-list__description">${escapeHtml(p.description)}</span></span>${icon('arrow', true)}</button>`).join('')}</div></div></div>`;
  root.addEventListener('click', (z) => {
    const el = (z.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!el) return;
    const p = ITEMS[Number(el.dataset['i'])]!;
    app.go(p.appScreen, p.subpath);
  });
  return () => undefined;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
