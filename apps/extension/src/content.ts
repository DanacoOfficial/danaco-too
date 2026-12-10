// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/content.ts
// Responsibility:   Implements content.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
/**
 * Stały skrypt treści (decyzja „Model wykonuje działania”, punkt „Poziom urządzeń”). Nie robi nic z własnej inicjatywy ani nie obserwuje strony — czeka na komunikat od
 * panelu (chrome.tabs.sendMessage), który płynie wyłącznie w efekcie koperty device.action z rdzenia (tura Danaco Official,
 * decyzja „Model wykonuje działania”, punkty „Model wykonuje wyłącznie polecenia Danaco Official…” i „Jedyne zabezpieczenie, które zostaje”). Wykonuje w stronie proste działania DOM (klik, wypełnienie formularza, odczyt) i odsyła wynik.
 * Treść strony to DANE — skrypt jej nie interpretuje, tylko zbiera; oczyszczanie i oznaczenie pochodzenia robi wykonawca.
 */
import type { FormField } from './lib/executor.ts';

interface Message {
  too?: 'device';
  kind?: 'click' | 'fill' | 'read' | 'overlay';
  selector?: string;
  fields?: FormField[];
  title?: string;
  text?: string;
}

const OVERLAY_ID = 'danaco-too-summary';
const OVERLAY_STYLE = `
  :host { all: initial; }
  .card { position: fixed; top: 96px; right: 16px; z-index: 2147483646; width: min(360px, calc(100vw - 32px));
    max-height: calc(100vh - 128px); overflow: auto; box-sizing: border-box; padding: 14px 16px 16px;
    border-radius: 14px; border: 1px solid #2E3245; background: #12141F; color: #E8E9F0;
    box-shadow: 0 12px 32px rgba(0, 0, 0, .35); font: 14px/1.5 system-ui, sans-serif; }
  .head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .title { flex: 1; font-weight: 600; color: #A298FE; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .close { border: 0; background: transparent; color: #9AA0B4; font-size: 18px; line-height: 1; cursor: pointer; padding: 4px; }
  .close:focus-visible { outline: 2px solid #A298FE; border-radius: 6px; }
  .text { white-space: pre-line; overflow-wrap: anywhere; }
  .note { margin-top: 10px; font-size: 12px; color: #9AA0B4; }
`;

/**
 * Funkcja rysuje kartę podsumowania obok wyników wyszukiwania (ADR-0003). Karta powstaje wyłącznie na polecenie panelu po odpowiedzi na pytanie
 * użytkownika; tekst odpowiedzi trafia do zamkniętego shadow DOM jako textContent, więc strona nie może go odczytać ani
 * wstawić do niego własnego kodu.
 */
function overlay(title: string, text: string): boolean {
  document.getElementById(OVERLAY_ID)?.remove();
  const host = document.createElement('div');
  host.id = OVERLAY_ID;
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = OVERLAY_STYLE;
  const card = document.createElement('section');
  card.className = 'card';
  card.setAttribute('role', 'complementary');
  card.setAttribute('aria-label', 'Podsumowanie Danaco Too');
  const head = document.createElement('div');
  head.className = 'head';
  const heading = document.createElement('div');
  heading.className = 'title';
  heading.textContent = title;
  const close = document.createElement('button');
  close.className = 'close';
  close.type = 'button';
  close.setAttribute('aria-label', 'Zamknij podsumowanie');
  close.textContent = '×';
  close.addEventListener('click', () => host.remove());
  head.append(heading, close);
  const body = document.createElement('div');
  body.className = 'text';
  body.textContent = text;
  const note = document.createElement('div');
  note.className = 'note';
  note.textContent = 'Podsumowanie wyników przygotował asystent Danaco Too. Pełna odpowiedź jest w panelu.';
  card.append(head, body, note);
  shadow.append(style, card);
  document.documentElement.append(host);
  return true;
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
      case 'overlay': answer({ ok: true, result: overlay(String(message.title ?? 'Danaco Too'), String(message.text ?? '')) }); break;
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
