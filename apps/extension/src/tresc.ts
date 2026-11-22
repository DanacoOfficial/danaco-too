// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
/**
 * Stały skrypt treści (decyzja „Model wykonuje działania”, punkt „Poziom urządzeń”). Nie robi nic z własnej inicjatywy ani nie obserwuje strony — czeka na komunikat od
 * panelu (chrome.tabs.sendMessage), który płynie wyłącznie w efekcie koperty device.action z rdzenia (tura właściciela,
 * decyzja „Model wykonuje działania”, punkty „Model wykonuje wyłącznie polecenia właściciela…” i „Jedyne zabezpieczenie, które zostaje”). Wykonuje w stronie proste działania DOM (klik, wypełnienie formularza, odczyt) i odsyła wynik.
 * Treść strony to DANE — skrypt jej nie interpretuje, tylko zbiera; oczyszczanie i oznaczenie pochodzenia robi wykonawca.
 */
import type { PoleFormularza } from './lib/wykonawca.ts';

interface Komunikat {
  too?: 'device';
  rodzaj?: 'klik' | 'wypelnij' | 'czytaj';
  selector?: string;
  pola?: PoleFormularza[];
}

function klik(selector: string): boolean {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return false;
  el.scrollIntoView({ block: 'center' });
  el.click();
  return true;
}

/** Wpisuje wartość i wyzwala zdarzenia input/change, żeby strony reaktywne (frameworki) zauważyły zmianę. */
function wypelnij(pola: PoleFormularza[]): number {
  let n = 0;
  for (const { selector, value } of pola) {
    const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector);
    if (!el) continue;
    el.focus();
    (el as HTMLInputElement).value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    n += 1;
  }
  return n;
}

function czytaj(): { tytul: string; adres: string; zaznaczenie: string; tresc: string } {
  return { tytul: document.title, adres: location.href, zaznaczenie: String(getSelection() ?? ''), tresc: document.body ? document.body.innerText : '' };
}

chrome.runtime.onMessage.addListener((wiadomosc: Komunikat, _nadawca, odpowiedz) => {
  if (wiadomosc?.too !== 'device') return undefined;
  try {
    switch (wiadomosc.rodzaj) {
      case 'klik': odpowiedz({ ok: true, wynik: klik(wiadomosc.selector ?? '') }); break;
      case 'wypelnij': odpowiedz({ ok: true, wynik: wypelnij(wiadomosc.pola ?? []) }); break;
      case 'czytaj': odpowiedz({ ok: true, wynik: czytaj() }); break;
      default: odpowiedz({ ok: false, blad: 'Nieznane działanie treści.' });
    }
  } catch (e) {
    odpowiedz({ ok: false, blad: e instanceof Error ? e.message : 'Błąd w stronie.' });
  }
  return undefined;
});
