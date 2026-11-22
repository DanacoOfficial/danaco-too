// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Aplikacje: wersje testowe do pobrania (Android, Windows, rozszerzenie przeglądarki) z /releases/latest.json.
import { t, TEKST } from '../tekst/pl.ts';
import { esc, ikona, komunikatBledu, plakietka, stanPusty, stanSzkieletu } from './html.ts';
import { blokSzczegolow } from './tekst-html.ts';
import type { Aplikacja } from './typy.ts';

export interface PlikWydania {
  nazwa: string;
  wersja: string;
  plik: string;
  opis?: string;
  rozmiar?: number;
  sha256?: string;
}

const T = TEKST.aplikacje;
const OPISY: Record<string, string> = { android: T.android, windows: T.windows, rozszerzenie: T.rozszerzenie };

export function opisPliku(p: PlikWydania): string {
  if (p.opis) return p.opis;
  const n = p.nazwa.toLowerCase();
  return n.includes('android') ? OPISY['android']! : n.includes('windows') ? OPISY['windows']! : n.includes('rozszerz') || n.includes('extension') ? OPISY['rozszerzenie']! : T.wersjaTestowa;
}

export function formatRozmiaru(bajty?: number): string {
  if (!bajty) return '';
  return bajty >= 1_048_576 ? `${(bajty / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bajty / 1024))} KB`;
}

export function poprawnaListaWydan(dane: unknown): PlikWydania[] {
  const lista = (dane as { pliki?: unknown })?.pliki;
  if (!Array.isArray(lista)) throw new Error(T.zlyFormat);
  return lista.filter((p): p is PlikWydania => !!p && typeof p.nazwa === 'string' && typeof p.plik === 'string' && typeof p.wersja === 'string'
    && /^[A-Za-z0-9._-]+$/.test(p.plik));
}

export function montujAplikacje(_aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.tytul)}</h2></div>
    <div class="app-tresc" id="aplikacje" aria-live="polite" aria-busy="true">${stanSzkieletu()}</div>`;
  const kontener = korzen.querySelector<HTMLElement>('#aplikacje')!;
  let aktywny = true;
  async function wczytaj(): Promise<void> {
    try {
      const odp = await fetch('/releases/latest.json', { cache: 'no-cache' });
      if (!odp.ok) throw new Error(odp.status === 404 ? 'brak' : `HTTP ${odp.status}`);
      const pliki = poprawnaListaWydan(await odp.json());
      if (!aktywny) return;
      kontener.innerHTML = pliki.length === 0
        ? stanPusty('start', T.pusty.tytul, T.pusty.opis)
        : `<p class="app-pomoc">${esc(T.wstep)}</p><div class="too-siatka">${pliki.map((p) => `
          <article class="too-karta app-karta-wydania"><div class="app-rzad"><h3>${esc(p.nazwa)}</h3>${plakietka('akcent', p.wersja, true)}</div>
            <p class="app-pomoc">${esc(opisPliku(p))}</p>
            <div class="app-rzad"><a class="too-btn too-btn--glowny too-btn--maly" href="/releases/${encodeURIComponent(p.plik)}" download>${ikona('start', true)}${esc(p.rozmiar ? t(T.pobierzRozmiar, { rozmiar: formatRozmiaru(p.rozmiar) }) : T.pobierz)}</a></div>
            ${blokSzczegolow([t(T.plik, { plik: p.plik }), p.sha256 ? t(T.suma, { suma: p.sha256 }) : ''].filter(Boolean).join(' · '))}</article>`).join('')}</div>`;
    } catch (blad) {
      if (!aktywny) return;
      const brak = blad instanceof Error && blad.message === 'brak';
      const k = brak ? T.brak : T.blad;
      kontener.innerHTML = komunikatBledu(k.tytul, k.opis, 'ponow', brak ? '' : blokSzczegolow(blad instanceof Error ? blad.message : ''));
    } finally {
      kontener.setAttribute('aria-busy', 'false');
    }
  }
  korzen.addEventListener('click', (z) => { if ((z.target as HTMLElement).closest('[data-akcja=ponow]')) void wczytaj(); });
  void wczytaj();
  return () => { aktywny = false; };
}
