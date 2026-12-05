// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/content.ts
// Responsibility:   Implements content.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
/**
 * Stały skrypt treści (decyzja „Model wykonuje działania”, punkt „Poziom urządzeń”). Nie robi nic z własnej inicjatywy ani nie obserwuje strony — czeka na komunikat od
 * panelu (chrome.tabs.sendMessage), który płynie wyłącznie w efekcie koperty device.action z rdzenia (tura właściciela,
 * decyzja „Model wykonuje działania”, punkty „Model wykonuje wyłącznie polecenia właściciela…” i „Jedyne zabezpieczenie, które zostaje”). Wykonuje w stronie proste działania DOM (klik, wypełnienie formularza, odczyt) i odsyła wynik.
 * Treść strony to DANE — skrypt jej nie interpretuje, tylko zbiera; oczyszczanie i oznaczenie pochodzenia robi wykonawca.
 */
import type { FormField } from './lib/executor.ts';

interface Message {
  too?: 'device';
  kind?: 'click' | 'fill' | 'read';
  selector?: string;
  fields?: FormField[];
}

function click(selector: string): boolean {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return false;
  el.scrollIntoView({ block: 'center' });
  el.click();
  return true;
}

/** Wpisuje wartość i wyzwala zdarzenia input/change, żeby strony reaktywne (frameworki) zauważyły zmianę. */
function fill(fields: FormField[]): number {
  let n = 0;
  for (const { selector, value } of fields) {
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

function read(): { title: string; address: string; selection: string; content: string } {
  return { title: document.title, address: location.href, selection: String(getSelection() ?? ''), content: document.body ? document.body.innerText : '' };
}

chrome.runtime.onMessage.addListener((message: Message, _sender, answer) => {
  if (message?.too !== 'device') return undefined;
  try {
    switch (message.kind) {
      case 'click': answer({ ok: true, result: click(message.selector ?? '') }); break;
      case 'fill': answer({ ok: true, result: fill(message.fields ?? []) }); break;
      case 'read': answer({ ok: true, result: read() }); break;
      default: answer({ ok: false, error: 'Nieznane działanie treści.' });
    }
  } catch (e) {
    answer({ ok: false, error: e instanceof Error ? e.message : 'Błąd w stronie.' });
  }
  return undefined;
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
