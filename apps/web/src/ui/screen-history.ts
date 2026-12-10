// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-history.ts
// Responsibility:   Implements screen-history.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Historia rozmów: lista z rdzenia (GET /api/conversations), otwarcie wybranej rozmowy.
import { t, TEXT } from '../text/pl.ts';
import { relativeTime, escapeHtml, icon, emptyState, skeletonState } from './html.ts';
import { errorMessageFrom } from './text-html.ts';
import type { App } from './types.ts';

export function mountHistory(app: App, root: HTMLElement): () => void {
  const T = TEXT.history;
  root.innerHTML = `
    <div class="too-screen-head"><h1>${escapeHtml(T.title)}</h1><div class="too-screen-head__end">
      <button class="too-btn too-btn--quiet too-btn--small" type="button" data-action="refresh" aria-label="${escapeHtml(T.refreshAria)}">${escapeHtml(TEXT.general.refresh)}</button>
      <button class="too-btn too-btn--main too-btn--small" type="button" data-action="new">${icon('plus', true)}${escapeHtml(T.newConversation)}</button></div></div>
    <div class="app-content" id="content" aria-live="polite" aria-busy="true"></div>`;
  const content = root.querySelector<HTMLElement>('#content')!;
  let active = true;

  async function load(): Promise<void> {
    content.setAttribute('aria-busy', 'true');
    content.innerHTML = skeletonState();
    try {
      const result = await app.client.conversations(100);
      if (!active) return;
      content.innerHTML = result.items.length === 0
        ? emptyState('conversation', T.empty.title, T.empty.description)
        : `<div class="too-card app-card-list"><div class="too-list" role="list">${result.items.map((r) => `
          <button type="button" class="too-list__item app-list-row" role="listitem" data-id="${escapeHtml(r.conversationId)}"${app.conversation.conversationId === r.conversationId ? ' aria-current="true"' : ''}>
            <span class="too-icon-background">${icon('conversation')}</span>
            <span style="flex:1;min-width:0;text-align:left"><span class="too-list__title app-truncate" style="display:block">${escapeHtml(r.title || TEXT.navigation.untitledConversation)}</span><span class="too-list__description">${escapeHtml(t(T.lastChange, { time: relativeTime(r.updatedAt) }))}</span></span>
            ${icon('arrow', true)}</button>`).join('')}</div></div>`;
    } catch (error) {
      if (!active) return;
      content.innerHTML = errorMessageFrom(error, T.error, 'refresh');
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  root.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const line = target.closest<HTMLElement>('[data-id]');
    if (line) {
      void app.openConversation(line.dataset['id']!).then(() => app.go('conversation'))
        .catch(() => app.toast(TEXT.conversation.openError, 'error'));
      return;
    }
    const action = target.closest<HTMLElement>('[data-action]')?.dataset['action'];
    if (action === 'new') { app.newConversation(); app.go('conversation'); }
    if (action === 'refresh') void load();
  });
  void load();
  return () => { active = false; };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
