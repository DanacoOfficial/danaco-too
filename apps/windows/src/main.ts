// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/main.ts
// Responsibility:   Implements main.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
// Okno główne Danaco Too na Windows: klient webowy apps/web (te same ekrany i komponenty too-*) na warstwie natywnej.
// Różnice wobec przeglądarki: tożsamość w Menedżerze poświadczeń (src/platform/storage.ts, signature.ts), HTTP przez
// Rust (plugin http), WebSocket wprost do rdzenia, rejestracja jako „windows”, belka okna bez ramy i powiadomienia.
// Wygląd: tokeny w src/appearance/tokens.css (kopia apps/web/src/styles/too.css; podmiana: tools/sync-tokens.sh).
import './appearance/tokens.css';
import '../../web/src/styles/kit.css';
import '../../web/src/styles/application.css';
import './appearance/window.css';
import { TooApp } from '../../web/src/ui/app.ts';
import { registerComponents } from '../../web/src/ui/html.ts';
import { applyAppearance } from '../../web/src/ui/theme.ts';
import type { WsSocket } from '../../web/src/core/ws.ts';
import { WindowsClient } from './platform/client.ts';
import { WindowsStore } from './platform/storage.ts';
import { coreWsAddress, log, coreFetch, loadConfiguration, installFetch, syncTime } from './platform/native.ts';
import { installWindow } from './platform/window.ts';

async function start(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) throw new Error('Brak elementu #app');
  const configuration = await loadConfiguration();
  document.documentElement.dataset['platform'] = 'windows';
  installFetch(configuration.coreUrl);
  // Poprawka zegara przed pierwszym podpisanym żądaniem (rdzeń odrzuca znaczniki czasu spoza okna), potem co 10 minut.
  await syncTime(configuration.coreUrl);
  window.setInterval(() => void syncTime(configuration.coreUrl), 600_000);
  applyAppearance();
  registerComponents();
  const wsAddress = coreWsAddress(configuration.coreUrl);
  const app = new TooApp(
    new WindowsClient(configuration.coreUrl, coreFetch),
    new WindowsStore(),
    () => new WebSocket(wsAddress) as unknown as WsSocket,
  );
  installWindow(app, root);
  log(`interfejs: start (rdzeń ${configuration.coreUrl}, klucz: ${configuration.keyProtection})`);
  await app.start(root);
}

void start().catch((error: unknown) => {
  log(`interfejs: błąd startu ${String(error).slice(0, 200)}`);
  const root = document.getElementById('app');
  if (root) root.textContent = `Nie udało się uruchomić Danaco Too: ${String(error)}`;
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
