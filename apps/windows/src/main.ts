// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Okno główne Danaco Too na Windows: klient webowy apps/web (te same ekrany i komponenty too-*) na warstwie natywnej.
// Różnice wobec przeglądarki: tożsamość w Menedżerze poświadczeń (src/platforma/magazyn.ts, podpis.ts), HTTP przez
// Rust (plugin http), WebSocket wprost do rdzenia, rejestracja jako „windows”, belka okna bez ramy i powiadomienia.
// Wygląd: tokeny w src/wyglad/tokeny.css (kopia apps/web/src/styles/too.css; podmiana: tools/podmien-tokeny.sh).
import './wyglad/tokeny.css';
import '../../web/src/styles/zestaw.css';
import '../../web/src/styles/aplikacja.css';
import './wyglad/okno.css';
import { AplikacjaToo } from '../../web/src/ui/app.ts';
import { zarejestrujKomponenty } from '../../web/src/ui/html.ts';
import { zastosujWyglad } from '../../web/src/ui/motyw.ts';
import type { GniazdoWs } from '../../web/src/core/ws.ts';
import { KlientWindows } from './platforma/klient.ts';
import { MagazynWindows } from './platforma/magazyn.ts';
import { adresWsRdzenia, dziennik, fetchRdzenia, wczytajKonfiguracje, zainstalujFetch, zsynchronizujCzas } from './platforma/natywny.ts';
import { zainstalujOkno } from './platforma/okno.ts';

async function start(): Promise<void> {
  const korzen = document.getElementById('aplikacja');
  if (!korzen) throw new Error('Brak elementu #aplikacja');
  const konfiguracja = await wczytajKonfiguracje();
  document.documentElement.dataset['platforma'] = 'windows';
  zainstalujFetch(konfiguracja.coreUrl);
  // Poprawka zegara przed pierwszym podpisanym żądaniem (rdzeń odrzuca znaczniki czasu spoza okna), potem co 10 minut.
  await zsynchronizujCzas(konfiguracja.coreUrl);
  window.setInterval(() => void zsynchronizujCzas(konfiguracja.coreUrl), 600_000);
  zastosujWyglad();
  zarejestrujKomponenty();
  const adresWs = adresWsRdzenia(konfiguracja.coreUrl);
  const aplikacja = new AplikacjaToo(
    new KlientWindows(konfiguracja.coreUrl, fetchRdzenia),
    new MagazynWindows(),
    () => new WebSocket(adresWs) as unknown as GniazdoWs,
  );
  zainstalujOkno(aplikacja, korzen);
  dziennik(`interfejs: start (rdzeń ${konfiguracja.coreUrl}, klucz: ${konfiguracja.ochronaKlucza})`);
  await aplikacja.start(korzen);
}

void start().catch((blad: unknown) => {
  dziennik(`interfejs: błąd startu ${String(blad).slice(0, 200)}`);
  const korzen = document.getElementById('aplikacja');
  if (korzen) korzen.textContent = `Nie udało się uruchomić Danaco Too: ${String(blad)}`;
});
