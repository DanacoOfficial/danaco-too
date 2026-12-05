// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// „Więcej” (telefon — czwarta pozycja nawigacji dolnej): pozostałe moduły i ustawienia.
import { TEXT } from '../text/pl.ts';
import { icon, esc } from './html.ts';
import type { App, ScreenName } from './types.ts';

const W = TEXT.more;
const N = TEXT.navigation;
const ITEMS: { appScreen: ScreenName; name: string; description: string; icon: string; subpath?: string }[] = [
  { appScreen: 'wiadomosci', name: N.messages, description: W.messages, icon: 'wiadomosc' },
  { appScreen: 'pamiec', name: N.memory, description: W.memory, icon: 'pamiec' },
  { appScreen: 'dziennik', name: N.log, description: W.log, icon: 'dziennik' },
  { appScreen: 'historia', name: N.historyItems, description: W.historyItems, icon: 'rozmowa' },
  { appScreen: 'ustawienia', name: TEXT.settings.groups.accesses.name, description: W.accesses, icon: 'klodka', subpath: 'dostepy' },
  { appScreen: 'ustawienia', name: N.settings, description: W.settings, icon: 'ustawienia' },
  { appScreen: 'aplikacje', name: N.apps, description: W.apps, icon: 'start' },
];

export function mountMore(app: App, root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(W.title)}</h2></div>
    <div class="app-tresc"><div class="too-karta app-karta-lista"><div class="too-lista">${ITEMS.map((p, i) => `
      <button type="button" class="too-lista__poz app-wiersz" data-i="${i}"><span class="too-ikona-tlo">${icon(p.icon)}</span>
        <span style="flex:1;text-align:left"><span class="too-lista__tytul" style="display:block">${esc(p.name)}</span><span class="too-lista__opis">${esc(p.description)}</span></span>${icon('strzalka', true)}</button>`).join('')}</div></div></div>`;
  root.addEventListener('click', (z) => {
    const el = (z.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!el) return;
    const p = ITEMS[Number(el.dataset['i'])]!;
    app.go(p.appScreen, p.subpath);
  });
  return () => undefined;
}
