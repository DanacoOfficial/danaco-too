// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Pomocniki szablonów: ucieczka znaków, ikony (zestaw too-ikony.svg), plakietki i formatowanie czasu.
import { TEKST } from '../tekst/pl.ts';

const ZNAKI: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(tekst: unknown): string {
  return String(tekst ?? '').replace(/[&<>"']/g, (z) => ZNAKI[z]!);
}

export const SPRITE_IKON = '/too-ikony.svg';

/** Ikona z zestawu (`#i-<nazwa>` w too-ikony.svg), obrys 1,75 px; `mala` = 16 px. */
export function ikona(nazwa: string, mala = false): string {
  return `<too-ikona nazwa="${esc(nazwa)}"${mala ? ' mala' : ''}></too-ikona>`;
}

/** Rejestruje komponenty `too-*` (element <too-ikona nazwa="…" [mala]>); wywoływane w przeglądarce. */
export function zarejestrujKomponenty(): void {
  if (customElements.get('too-ikona')) return;
  class TooIkona extends HTMLElement {
    static get observedAttributes(): string[] {
      return ['nazwa', 'mala'];
    }
    connectedCallback(): void {
      this.rysuj();
    }
    attributeChangedCallback(): void {
      this.rysuj();
    }
    private rysuj(): void {
      const mala = this.hasAttribute('mala');
      this.innerHTML = `<svg class="too-i${mala ? ' too-i--s' : ''}" aria-hidden="true"><use href="${SPRITE_IKON}#i-${esc(this.getAttribute('nazwa') ?? '')}"/></svg>`;
    }
  }
  customElements.define('too-ikona', TooIkona);
}

export type RodzajPlakietki = 'ok' | 'uwaga' | 'blad' | 'akcent' | 'too' | 'decyzja' | '';

/** Plakietka stanu — zawsze z tekstem (nie samym kolorem). `bezKropki` dla liczników. */
export function plakietka(rodzaj: RodzajPlakietki, tekst: string, bezKropki = false): string {
  return `<span class="too-plakietka${rodzaj ? ` too-plakietka--${rodzaj}` : ''}${bezKropki ? ' too-plakietka--bez-kropki' : ''}">${esc(tekst)}</span>`;
}

export function dataKrotka(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function godzina(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

/** Czas względny dla list: „dziś 09:41”, „wczoraj”, „13.10”. */
export function czasWzgledny(iso: string | undefined, teraz: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dzien = (x: Date): number => Math.floor(new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() / 86_400_000);
  const roznica = dzien(teraz) - dzien(d);
  if (roznica === 0) return godzina(iso);
  if (roznica === 1) return TEKST.ogolne.wczoraj;
  return d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
}

/** Kwota w złotych z przecinkiem; przeliczenie z USD wg stałego kursu nie jest robione — wartości pokazujemy w USD. */
export function usd(kwota: number | undefined): string {
  return `${(kwota ?? 0).toFixed(2).replace('.', ',')} USD`;
}

export function inicjaly(nazwa: string): string {
  const czesci = nazwa.replace(/[<>@.].*$/, '').trim().split(/\s+/).filter(Boolean);
  const litery = czesci.length >= 2 ? czesci[0]![0]! + czesci[1]![0]! : (czesci[0] ?? '?').slice(0, 2);
  return litery.toUpperCase();
}

export function stanSzkieletu(): string {
  return `<div class="too-karta app-szkielet" aria-busy="true" aria-label="${esc(TEKST.ogolne.ladowanie)}"><div class="too-szkielet" style="width:40%"></div><div class="too-szkielet" style="width:92%"></div><div class="too-szkielet" style="width:76%"></div></div>`;
}

/** Komunikat błędu: co się stało, co zrobić, opcjonalny przycisk ponowienia i gotowy HTML bloku „Szczegóły”. */
export function komunikatBledu(tytul: string, opis: string, akcja?: string, szczegolyHtml = ''): string {
  return `<div class="too-komunikat too-komunikat--blad" role="alert">${ikona('uwaga')}<div><div class="too-komunikat__tytul">${esc(tytul)}</div><div class="too-komunikat__opis">${esc(opis)}</div>${szczegolyHtml}${
    akcja ? `<button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="${esc(akcja)}" style="margin-top:10px">${esc(TEKST.ogolne.sprobujPonownie)}</button>` : ''}</div></div>`;
}

export function stanPusty(ikonaNazwa: string, tytul: string, opis: string): string {
  return `<div class="app-pusty">${ikona(ikonaNazwa)}<h3>${esc(tytul)}</h3><p>${esc(opis)}</p></div>`;
}
