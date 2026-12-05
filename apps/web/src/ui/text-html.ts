// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/text-html.ts
// Responsibility:   Implements text-html.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Wstawianie tekstów z zestawu do HTML: fragmenty `code` jako <code>, rozwijany blok „Szczegóły”.
import { TEXT } from '../text/pl.ts';
import { errorDescription, type Message } from '../text/errors.ts';
import { escapeHtml, errorMessage } from './html.ts';

/** Funkcja zamienia znaki na ucieczki i fragmenty w odwrotnych apostrofach na <code>. */
export function withCode(text: string): string {
  return escapeHtml(text).replace(/`([^`]+)`/g, '<code class="too-mono">$1</code>');
}

/** Funkcja zwraca rozwijany blok „Szczegóły” dla informacji technicznych; pusty tekst oznacza brak bloku. */
export function detailsBlock(text: string | undefined): string {
  if (!text) return '';
  return `<details class="app-details"><summary>${escapeHtml(TEXT.general.details)}</summary><p>${withCode(text)}</p></details>`;
}

/** Funkcja zwraca komunikat błędu z dowolnego wyjątku: tytuł i opis dla użytkownika, szczegóły techniczne w bloku „Szczegóły”. */
export function errorMessageFrom(error: unknown, fallback: Message, action?: string): string {
  const o = errorDescription(error, fallback);
  return errorMessage(o.title, o.description, action, detailsBlock(o.details));
}

/** Funkcja zwraca tytuł błędu do dymka powiadomienia. */
export function titleFromError(error: unknown, fallback: string): string {
  return errorDescription(error, fallback).title;
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
