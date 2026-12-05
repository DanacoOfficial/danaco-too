// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Historia rozmów: lista z rdzenia (GET /api/conversations), otwarcie wybranej rozmowy.
import { t, TEXT } from '../text/pl.ts';
import { relativeTime, esc, icon, emptyState, skeletonState } from './html.ts';
import { errorMessageFrom } from './text-html.ts';
import type { App } from './types.ts';

export function mountHistory(app: App, root: HTMLElement): () => void {
  const T = TEXT.historyItems;
  root.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.title)}</h2><div class="too-ekran-glowa__koniec">
      <button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" aria-label="${esc(T.refreshAria)}">${esc(TEXT.general.refresh)}</button>
      <button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="nowa">${icon('plus', true)}${esc(T.fresh)}</button></div></div>
    <div class="app-tresc" id="zawartosc" aria-live="polite" aria-busy="true"></div>`;
  const content = root.querySelector<HTMLElement>('#zawartosc')!;
  let active = true;

  async function load(): Promise<void> {
    content.setAttribute('aria-busy', 'true');
    content.innerHTML = skeletonState();
    try {
      const result = await app.client.conversations(100);
      if (!active) return;
      content.innerHTML = result.items.length === 0
        ? emptyState('rozmowa', T.empty.title, T.empty.description)
        : `<div class="too-karta app-karta-lista"><div class="too-lista" role="list">${result.items.map((r) => `
          <button type="button" class="too-lista__poz app-wiersz" role="listitem" data-id="${esc(r.conversationId)}"${app.conversation.conversationId === r.conversationId ? ' aria-current="true"' : ''}>
            <span class="too-ikona-tlo">${icon('rozmowa')}</span>
            <span style="flex:1;min-width:0;text-align:left"><span class="too-lista__tytul app-ucinaj" style="display:block">${esc(r.title || TEXT.navigation.untitledConversation)}</span><span class="too-lista__opis">${esc(t(T.lastChange, { time: relativeTime(r.updatedAt) }))}</span></span>
            ${icon('strzalka', true)}</button>`).join('')}</div></div>`;
    } catch (error) {
      if (!active) return;
      content.innerHTML = errorMessageFrom(error, T.error, 'odswiez');
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const line = target.closest<HTMLElement>('[data-id]');
    if (line) {
      void app.openConversation(line.dataset['id']!).then(() => app.go('rozmowa'))
        .catch(() => app.toast(TEXT.conversation.openError, 'blad'));
      return;
    }
    const action = target.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    if (action === 'nowa') { app.newConversation(); app.go('rozmowa'); }
    if (action === 'odswiez') void load();
  });
  void load();
  return () => { active = false; };
}
