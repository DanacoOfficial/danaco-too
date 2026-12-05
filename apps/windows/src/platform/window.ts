// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/platform/window.ts
// Responsibility:   Implements window.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Okno bez ramy: belka klienta webowego (.app-bar) staje się paskiem tytułu Windows (przeciąganie, podwójne
// kliknięcie = maksymalizacja) z przyciskami Minimalizuj / Maksymalizuj / Zamknij (do zasobnika).
// Do tego: nawigacja z menu zasobnika i powiadomienia systemowe o odpowiedziach i zdarzeniach rdzenia.
import type { Envelope } from '@danaco-too/contract';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { TooApp } from '../../../web/src/ui/app.ts';
import { log, notify } from './native.ts';

const ICONS = {
  minimize: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5h8" /></svg>',
  maximize: '<svg viewBox="0 0 10 10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7" /></svg>',
  close: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" /></svg>',
};

function windowControl(): HTMLElement {
  const appWindow = getCurrentWindow();
  const container = document.createElement('div');
  container.className = 'window-controls';
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'Sterowanie oknem');
  const button = (name: keyof typeof ICONS, label: string, action: () => Promise<void>): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `window-controls__button window-controls__button--${name}`;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.dataset['testid'] = `window-${name}`;
    b.innerHTML = ICONS[name];
    b.addEventListener('click', () => void action().catch(() => undefined));
    return b;
  };
  container.append(
    button('minimize', 'Minimalizuj', () => appWindow.minimize()),
    button('maximize', 'Maksymalizuj', () => appWindow.toggleMaximize()),
    button('close', 'Zamknij do zasobnika', () => appWindow.close()),
  );
  return container;
}

/** Dodaje do każdej nowej belki obszar przeciągania i przyciski okna (belkę przebudowuje powłoka przy każdym logowaniu). */
function handleBar(root: HTMLElement): void {
  const arrange = (): void => {
    for (const bar of root.querySelectorAll<HTMLElement>('.app-bar:not([data-window])')) {
      bar.dataset['window'] = '1';
      bar.setAttribute('data-tauri-drag-region', '');
      bar.append(windowControl());
    }
  };
  new MutationObserver(arrange).observe(root, { childList: true, subtree: true });
  arrange();
}

function lastAnswer(app: TooApp): string {
  const bubbles = app.conversation.bubbles;
  for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i]!.role === 'assistant') return bubbles[i]!.text;
  return '';
}

/** Okno nie jest przed użytkownikiem (ukryte w zasobniku, zminimalizowane albo w tle). */
function backgroundWindow(): boolean {
  return document.hidden || !document.hasFocus();
}

/**
 * Powiadomienia systemowe: koniec odpowiedzi modelu, gdy okno jest w tle, oraz `notify.created` z rdzenia.
 * Powłoka klienta webowego czyści swoich słuchaczy przy każdym parowaniu, dlatego obsługę zdarzeń opakowujemy
 * na poziomie instancji (metoda `handle` powłoki wywoływana dla każdej koperty strumienia).
 */
function attachEvents(app: TooApp): void {
  const instance = app as unknown as { handle: (k: Envelope) => void };
  const original = instance.handle.bind(app);
  instance.handle = (envelope: Envelope): void => {
    original(envelope);
    const payload = (envelope.payload ?? {}) as Record<string, unknown>;
    switch (envelope.type) {
      case 'stream.ready':
        log('strumień zdarzeń: gotowy');
        break;
      case 'chat.end':
        log(`odpowiedź: koniec (${String(payload['reason'] ?? '')})`);
        if (backgroundWindow()) notify('Danaco Too — odpowiedź gotowa', lastAnswer(app).replace(/\s+/g, ' ').slice(0, 200) || 'Asystent odpowiedział.');
        break;
      case 'notify.created':
        notify(String(payload['title'] ?? 'Danaco Too'), String(payload['body'] ?? payload['text'] ?? ''));
        break;
      default:
        break;
    }
  };
}

function attachTray(app: TooApp): void {
  void listen<string>('navigation', (eventValue) => {
    if (!app.identity) return;
    if (eventValue.payload === 'settings') app.go('settings');
    if (eventValue.payload === 'new-conversation') {
      app.newConversation();
      app.go('conversation');
    }
  });
}

export function installWindow(app: TooApp, root: HTMLElement): void {
  handleBar(root);
  attachEvents(app);
  attachTray(app);
  window.addEventListener('error', (z) => log(`błąd JS: ${z.message}`));
  window.addEventListener('unhandledrejection', (z) => log(`odrzucenie: ${String((z.reason as Error)?.message ?? z.reason).slice(0, 200)}`));
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
