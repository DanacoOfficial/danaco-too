// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/platform/native.ts
// Responsibility:   Implements native.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Adapter do warstwy natywnej (Rust): konfiguracja, HTTP do rdzenia przez plugin http (bez CORS, ze strumieniem SSE),
// gniazdo WebSocket do rdzenia, powiadomienia i dziennik techniczny.
import { invoke } from '@tauri-apps/api/core';
import { fetch as fetchTauri } from '@tauri-apps/plugin-http';
import { setFromHeaderDate } from './time.ts';

export interface Configuration {
  coreUrl: string;
  version: string;
  keyProtection: string;
  windowShortcut: string;
  helperShortcut: string;
}

let configuration: Configuration | null = null;

export async function loadConfiguration(): Promise<Configuration> {
  configuration ??= await invoke<Configuration>('configuration');
  return configuration;
}

export function currentConfiguration(): Configuration | null {
  return configuration;
}

/** Funkcja zwraca adres gniazda zdarzeń rdzenia: z https://host robi wss://host/ws. */
export function coreWsAddress(coreUrl: string): string {
  return `${coreUrl.replace(/^http/, 'ws')}/ws`;
}

/** Funkcja wykonuje żądanie HTTP do rdzenia przez Rust (plugin http, zakres wyłącznie too.danaco-group.pl). */
export function coreFetch(address: string, options?: RequestInit): Promise<Response> {
  return fetchTauri(address, options).catch((error: unknown) => {
    if (!(options?.signal?.aborted)) log(`http: ${String(error).slice(0, 160)}`);
    throw error;
  });
}

/**
 * Ekrany klienta webowego wołają `fetch('/releases/…')` względnie do własnego hosta. W aplikacji tym hostem jest rdzeń,
 * więc względne adresy rdzenia (/api, /releases) idą przez plugin http; zasoby lokalne (fonty, ikony) zostają w webview.
 */
export function installFetch(coreUrl: string): void {
  const original = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, options?: RequestInit) => {
    if (typeof input === 'string' && /^\/(api|releases)\//.test(input)) return coreFetch(coreUrl + input, options);
    return original(input, options);
  }) as typeof window.fetch;
}

export function notify(title: string, content: string): void {
  void invoke('notify', { title, content }).catch(() => undefined);
}

/** Funkcja zapisuje wiersz dziennika technicznego aplikacji (%LOCALAPPDATA%\pl.danaco.too.windows\logs\too.log), bez treści rozmów. */
export function log(line: string): void {
  void invoke('write_to_log', { line }).catch(() => undefined);
}

/** Porównuje zegar z rdzeniem (nagłówek Date z /api/health) i ustawia poprawkę czasu podpisów — w interfejsie i w Rust. */
export async function syncTime(coreUrl: string): Promise<void> {
  try {
    const sent = Date.now();
    const answer = await fetchTauri(`${coreUrl}/api/health`, { signal: AbortSignal.timeout(5_000) });
    const received = Date.now();
    const offset = setFromHeaderDate(answer.headers.get('date'), sent, received);
    await invoke('set_clock_offset', { seconds: offset });
    if (offset !== 0) log(`zegar: przesunięcie wobec rdzenia ${offset} s`);
  } catch {
    /* Brak sieci powoduje, że podpisy używają zegara komputera; ponowienie następuje przy następnej synchronizacji. */
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
