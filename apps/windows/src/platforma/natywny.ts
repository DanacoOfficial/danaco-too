// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Most do warstwy natywnej (Rust): konfiguracja, HTTP do rdzenia przez plugin http (bez CORS, ze strumieniem SSE),
// gniazdo WebSocket do rdzenia, powiadomienia i dziennik techniczny.
import { invoke } from '@tauri-apps/api/core';
import { fetch as fetchTauri } from '@tauri-apps/plugin-http';
import { ustawZNaglowkaDate } from './czas.ts';

export interface Konfiguracja {
  coreUrl: string;
  wersja: string;
  ochronaKlucza: string;
  skrotOkna: string;
  skrotPomocnika: string;
}

let konfiguracja: Konfiguracja | null = null;

export async function wczytajKonfiguracje(): Promise<Konfiguracja> {
  konfiguracja ??= await invoke<Konfiguracja>('konfiguracja');
  return konfiguracja;
}

export function biezacaKonfiguracja(): Konfiguracja | null {
  return konfiguracja;
}

/** Adres gniazda zdarzeń rdzenia: https://host → wss://host/ws. */
export function adresWsRdzenia(coreUrl: string): string {
  return `${coreUrl.replace(/^http/, 'ws')}/ws`;
}

/** Żądanie HTTP do rdzenia wykonywane przez Rust (plugin http, zakres wyłącznie too.danaco-group.pl). */
export function fetchRdzenia(adres: string, opcje?: RequestInit): Promise<Response> {
  return fetchTauri(adres, opcje).catch((blad: unknown) => {
    if (!(opcje?.signal?.aborted)) dziennik(`http: ${String(blad).slice(0, 160)}`);
    throw blad;
  });
}

/**
 * Ekrany klienta webowego wołają `fetch('/releases/…')` względnie do własnego hosta. W aplikacji tym hostem jest rdzeń,
 * więc względne adresy rdzenia (/api, /releases) idą przez plugin http; zasoby lokalne (fonty, ikony) zostają w webview.
 */
export function zainstalujFetch(coreUrl: string): void {
  const oryginalny = window.fetch.bind(window);
  window.fetch = ((wejscie: RequestInfo | URL, opcje?: RequestInit) => {
    if (typeof wejscie === 'string' && /^\/(api|releases)\//.test(wejscie)) return fetchRdzenia(coreUrl + wejscie, opcje);
    return oryginalny(wejscie, opcje);
  }) as typeof window.fetch;
}

export function powiadom(tytul: string, tresc: string): void {
  void invoke('powiadom', { tytul, tresc }).catch(() => undefined);
}

/** Wiersz dziennika technicznego aplikacji (%LOCALAPPDATA%\pl.danaco.too.windows\logs\too.log) — bez treści rozmów. */
export function dziennik(wiersz: string): void {
  void invoke('zapisz_w_dzienniku', { wiersz }).catch(() => undefined);
}

/** Porównuje zegar z rdzeniem (nagłówek Date z /api/zdrowie) i ustawia poprawkę czasu podpisów — w interfejsie i w Rust. */
export async function zsynchronizujCzas(coreUrl: string): Promise<void> {
  try {
    const wyslano = Date.now();
    const odpowiedz = await fetchTauri(`${coreUrl}/api/zdrowie`, { signal: AbortSignal.timeout(5_000) });
    const odebrano = Date.now();
    const przesuniecie = ustawZNaglowkaDate(odpowiedz.headers.get('date'), wyslano, odebrano);
    await invoke('ustaw_przesuniecie_zegara', { sekundy: przesuniecie });
    if (przesuniecie !== 0) dziennik(`zegar: przesunięcie wobec rdzenia ${przesuniecie} s`);
  } catch {
    /* brak sieci — podpisy z zegarem komputera; ponowienie przy następnej synchronizacji */
  }
}
