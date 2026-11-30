// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Okno bez ramy: belka klienta webowego (.app-belka) staje się paskiem tytułu Windows (przeciąganie, podwójne
// kliknięcie = maksymalizacja) z przyciskami Minimalizuj / Maksymalizuj / Zamknij (do zasobnika).
// Do tego: nawigacja z menu zasobnika i powiadomienia systemowe o odpowiedziach i zdarzeniach rdzenia.
import type { Envelope } from '@danaco-too/contract';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { AplikacjaToo } from '../../../web/src/ui/app.ts';
import { dziennik, powiadom } from './natywny.ts';

const IKONY = {
  minimalizuj: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5h8" /></svg>',
  maksymalizuj: '<svg viewBox="0 0 10 10" aria-hidden="true"><rect x="1.5" y="1.5" width="7" height="7" /></svg>',
  zamknij: '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" /></svg>',
};

function sterowanieOkna(): HTMLElement {
  const okno = getCurrentWindow();
  const kontener = document.createElement('div');
  kontener.className = 'okno-sterowanie';
  kontener.setAttribute('role', 'group');
  kontener.setAttribute('aria-label', 'Sterowanie oknem');
  const przycisk = (nazwa: keyof typeof IKONY, etykieta: string, dzialanie: () => Promise<void>): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `okno-sterowanie__przycisk okno-sterowanie__przycisk--${nazwa}`;
    b.title = etykieta;
    b.setAttribute('aria-label', etykieta);
    b.dataset['testid'] = `okno-${nazwa}`;
    b.innerHTML = IKONY[nazwa];
    b.addEventListener('click', () => void dzialanie().catch(() => undefined));
    return b;
  };
  kontener.append(
    przycisk('minimalizuj', 'Minimalizuj', () => okno.minimize()),
    przycisk('maksymalizuj', 'Maksymalizuj', () => okno.toggleMaximize()),
    przycisk('zamknij', 'Zamknij do zasobnika', () => okno.close()),
  );
  return kontener;
}

/** Dodaje do każdej nowej belki obszar przeciągania i przyciski okna (belkę przebudowuje powłoka przy każdym logowaniu). */
function obsluzBelki(korzen: HTMLElement): void {
  const urzadz = (): void => {
    for (const belka of korzen.querySelectorAll<HTMLElement>('.app-belka:not([data-okno])')) {
      belka.dataset['okno'] = '1';
      belka.setAttribute('data-tauri-drag-region', '');
      belka.append(sterowanieOkna());
    }
  };
  new MutationObserver(urzadz).observe(korzen, { childList: true, subtree: true });
  urzadz();
}

function ostatniaOdpowiedz(aplikacja: AplikacjaToo): string {
  const dymki = aplikacja.rozmowa.dymki;
  for (let i = dymki.length - 1; i >= 0; i--) if (dymki[i]!.rola === 'assistant') return dymki[i]!.tekst;
  return '';
}

/** Okno nie jest przed użytkownikiem (ukryte w zasobniku, zminimalizowane albo w tle). */
function oknoWTle(): boolean {
  return document.hidden || !document.hasFocus();
}

/**
 * Powiadomienia systemowe: koniec odpowiedzi modelu, gdy okno jest w tle, oraz `notify.created` z rdzenia.
 * Powłoka klienta webowego czyści swoich słuchaczy przy każdym parowaniu, dlatego obsługę zdarzeń opakowujemy
 * na poziomie instancji (metoda `obsluz` powłoki wywoływana dla każdej koperty strumienia).
 */
function podlaczZdarzenia(aplikacja: AplikacjaToo): void {
  const instancja = aplikacja as unknown as { obsluz: (k: Envelope) => void };
  const oryginalna = instancja.obsluz.bind(aplikacja);
  instancja.obsluz = (koperta: Envelope): void => {
    oryginalna(koperta);
    const ladunek = (koperta.payload ?? {}) as Record<string, unknown>;
    switch (koperta.type) {
      case 'stream.ready':
        dziennik('strumień zdarzeń: gotowy');
        break;
      case 'chat.end':
        dziennik(`odpowiedź: koniec (${String(ladunek['reason'] ?? '')})`);
        if (oknoWTle()) powiadom('Danaco Too — odpowiedź gotowa', ostatniaOdpowiedz(aplikacja).replace(/\s+/g, ' ').slice(0, 200) || 'Asystent odpowiedział.');
        break;
      case 'notify.created':
        powiadom(String(ladunek['title'] ?? 'Danaco Too'), String(ladunek['body'] ?? ladunek['text'] ?? ''));
        break;
      default:
        break;
    }
  };
}

function podlaczZasobnik(aplikacja: AplikacjaToo): void {
  void listen<string>('nawigacja', (zdarzenie) => {
    if (!aplikacja.tozsamosc) return;
    if (zdarzenie.payload === 'ustawienia') aplikacja.idz('ustawienia');
    if (zdarzenie.payload === 'nowa-rozmowa') {
      aplikacja.nowaRozmowa();
      aplikacja.idz('rozmowa');
    }
  });
}

export function zainstalujOkno(aplikacja: AplikacjaToo, korzen: HTMLElement): void {
  obsluzBelki(korzen);
  podlaczZdarzenia(aplikacja);
  podlaczZasobnik(aplikacja);
  window.addEventListener('error', (z) => dziennik(`błąd JS: ${z.message}`));
  window.addEventListener('unhandledrejection', (z) => dziennik(`odrzucenie: ${String((z.reason as Error)?.message ?? z.reason).slice(0, 200)}`));
}
