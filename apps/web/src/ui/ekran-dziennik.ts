// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Dziennik działań (makieta too-12): oś czasu (telefon) i tabela (komputer) z wpisami audytu rdzenia (GET /api/audyt), cofnięcie, eksport CSV.
import type { AuditEntry } from '@danaco-too/contract';
import { TEKST } from '../tekst/pl.ts';
import { czasWzgledny, dataKrotka, esc, ikona, plakietka, stanPusty, stanSzkieletu } from './html.ts';
import { komunikatZBledu, tytulZBledu } from './tekst-html.ts';
import type { Aplikacja } from './typy.ts';

type Filtr = 'wszystko' | 'cofniecie' | 'bledy';

const T = TEKST.dziennik;
const IKONY: Record<string, string> = {
  'chat.message': 'rozmowa', 'conversation.create': 'rozmowa', 'memory.write': 'pamiec', 'memory.update': 'pamiec', 'memory.delete': 'pamiec',
  'memory.delete_hard': 'kosz', 'device.register': 'przegladarka', 'device.revoke': 'tarcza', 'queue.approve': 'ok', 'queue.reject': 'zamknij',
  'agents.start': 'agent', 'agents.stop': 'stop', 'autonomy.update': 'decyzja', 'access.add': 'klodka', 'access.revoke': 'klodka',
  'access.check': 'klodka', 'credential.use': 'klodka', 'mail.sync': 'wiadomosc', 'mail.draft': 'edytuj', 'audit.undo': 'start',
};

export function opisCzynnosci(akcja: string): { opis: string; ikona: string } {
  const opis = (T.czynnosci as Record<string, string>)[akcja];
  return opis ? { opis, ikona: IKONY[akcja] ?? 'dziennik' } : { opis: akcja, ikona: 'dziennik' };
}

/** Poziom wpisu w języku użytkownika (odczyt, zmiana, krytyczne). */
export function nazwaPoziomu(poziom: string): string {
  return (T.poziomy as Record<string, string>)[poziom] ?? poziom;
}

export function czyBlad(w: AuditEntry): boolean {
  return w.result !== 'ok' && w.result !== 'success';
}

export function filtruj(wpisy: AuditEntry[], filtr: Filtr): AuditEntry[] {
  if (filtr === 'cofniecie') return wpisy.filter((w) => w.undoable);
  if (filtr === 'bledy') return wpisy.filter(czyBlad);
  return wpisy;
}

export function csvDziennika(wpisy: AuditEntry[]): string {
  const komorka = (v: unknown): string => {
    let s = String(v ?? '');
    // Ochrona przed wstrzyknięciem formuł (CSV injection): komórka zaczynająca się od = + - @ (także po cudzysłowie/tabulatorze)
    // dostaje prefiks apostrofu, więc arkusz potraktuje ją jako tekst, a nie formułę.
    if (/^[=+\-@\t\r]/.test(s) || /^["']?[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return ['id,czas,aktor,czynnosc,poziom,wynik', ...wpisy.map((w) => [w.id, w.ts, w.actor, w.action, w.level, w.result].map(komorka).join(','))].join('\n');
}

function akcjaCofniecia(w: AuditEntry): string {
  if (w.undoable) return `<button class="app-akcja" type="button" data-cofnij="${w.id}">${esc(T.cofnij)}</button>`;
  return `<span class="app-akcja app-akcja--brak">${esc(T.bezCofniecia)}</span>`;
}

/** Kto wykonał działanie, w języku użytkownika: to urządzenie, inne urządzenie, system, asystent, agent. */
export function nazwaAktora(aktor: string, biezaceUrzadzenie?: string): string {
  const A = T.aktorzy;
  if (aktor === 'system') return A.system;
  if (aktor.startsWith('device:')) return aktor.slice(7) === biezaceUrzadzenie ? A.toUrzadzenie : A.inneUrzadzenie;
  if (aktor.startsWith('agent')) return A.agent;
  if (aktor === 'model' || aktor === 'assistant' || aktor === 'too') return A.asystent;
  return aktor;
}

/** Zapis techniczny wpisu (czynność, wykonawca, wynik) — w dymku podpowiedzi wiersza. */
function zapisTechniczny(w: AuditEntry): string {
  return `${w.action} · ${w.actor} · ${w.result}`;
}

function pozycjaOsi(w: AuditEntry, urzadzenie?: string): string {
  const n = opisCzynnosci(w.action);
  return `<div class="too-os-czasu__poz" data-wpis="${w.id}" data-czynnosc="${esc(w.action)}" title="${esc(zapisTechniczny(w))}"><span class="too-os-czasu__czas">${esc(czasWzgledny(w.ts))}</span>
    <span class="too-os-czasu__kropka ${czyBlad(w) ? 'too-os-czasu__kropka--blad' : 'too-os-czasu__kropka--ok'}">${ikona(n.ikona, true)}</span>
    <div><div class="app-dz__tytul">${esc(n.opis)}${akcjaCofniecia(w)}</div><div class="too-lista__opis too-dz">${esc(nazwaAktora(w.actor, urzadzenie))} · ${esc(czyBlad(w) ? T.blad : T.gotowe)}</div></div></div>`;
}

function wierszTabeli(w: AuditEntry, urzadzenie?: string): string {
  const n = opisCzynnosci(w.action);
  return `<tr data-wpis="${w.id}" data-czynnosc="${esc(w.action)}" title="${esc(zapisTechniczny(w))}"><td class="too-mono">${esc(dataKrotka(w.ts))}</td><td>${esc(n.opis)}</td><td class="too-dz">${esc(nazwaAktora(w.actor, urzadzenie))}</td><td>${esc(nazwaPoziomu(w.level))}</td>
    <td>${czyBlad(w) ? plakietka('blad', T.blad) : plakietka('ok', T.gotowe)}</td><td>${akcjaCofniecia(w)}</td></tr>`;
}

export function montujDziennik(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.tytul)}</h2><div class="too-ekran-glowa__koniec">
      <button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="csv">${ikona('plik', true)}${esc(T.eksport)}</button>
      <button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" aria-label="${esc(T.odswiezAria)}">${esc(TEKST.ogolne.odswiez)}</button></div></div>
    <div class="app-tresc">
      <div class="too-zakladki" role="group" aria-label="${esc(T.filtrAria)}">
        <button type="button" data-filtr="wszystko" aria-pressed="true">${esc(T.wszystkie)}</button>
        <button type="button" data-filtr="cofniecie" aria-pressed="false">${esc(T.doCofniecia)}</button>
        <button type="button" data-filtr="bledy" aria-pressed="false">${esc(T.bledy)}</button></div>
      <div id="zawartosc" aria-live="polite" aria-busy="true"></div></div>`;
  const zawartosc = korzen.querySelector<HTMLElement>('#zawartosc')!;
  let aktywny = true;
  let wpisy: AuditEntry[] = [];
  let filtr: Filtr = 'wszystko';

  function rysuj(): void {
    const lista = filtruj(wpisy, filtr);
    const pusty = wpisy.length === 0 ? T.pusty : T.pustyFiltr;
    zawartosc.innerHTML = lista.length === 0
      ? stanPusty('dziennik', pusty.tytul, pusty.opis)
      : `<div class="app-dz-os too-os-czasu too-sekwencja">${lista.map((w) => pozycjaOsi(w, aplikacja.tozsamosc?.deviceId)).join('')}</div>
         <div class="too-karta app-dz-tabela" style="padding:4px 8px"><table class="app-tabela"><thead><tr><th>${esc(T.kolumny.czas)}</th><th>${esc(T.kolumny.czynnosc)}</th><th>${esc(T.kolumny.zrodlo)}</th><th>${esc(T.kolumny.poziom)}</th><th>${esc(T.kolumny.stan)}</th><th></th></tr></thead><tbody>${lista.map((w) => wierszTabeli(w, aplikacja.tozsamosc?.deviceId)).join('')}</tbody></table></div>`;
  }

  async function wczytaj(): Promise<void> {
    zawartosc.setAttribute('aria-busy', 'true');
    zawartosc.innerHTML = stanSzkieletu();
    try {
      wpisy = (await aplikacja.klient.audyt(100)).items;
      if (!aktywny) return;
      rysuj();
    } catch (blad) {
      if (!aktywny) return;
      zawartosc.innerHTML = komunikatZBledu(blad, T.bladWczytania, 'odswiez');
    } finally {
      zawartosc.setAttribute('aria-busy', 'false');
    }
  }

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const filtrEl = cel.closest<HTMLElement>('[data-filtr]');
    if (filtrEl) {
      filtr = filtrEl.dataset['filtr'] as Filtr;
      for (const b of korzen.querySelectorAll<HTMLElement>('[data-filtr]')) b.setAttribute('aria-pressed', String(b === filtrEl));
      rysuj();
      return;
    }
    const cofnij = cel.closest<HTMLElement>('[data-cofnij]');
    if (cofnij) {
      cofnij.setAttribute('disabled', '');
      void aplikacja.klient.cofnij(Number(cofnij.dataset['cofnij']))
        .then(() => { aplikacja.toast(T.cofnieto); return wczytaj(); })
        .catch((e) => { cofnij.removeAttribute('disabled'); aplikacja.toast(tytulZBledu(e, T.cofnijBlad), 'blad'); });
      return;
    }
    const akcja = cel.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    if (akcja === 'odswiez') void wczytaj();
    if (akcja === 'csv') {
      const url = URL.createObjectURL(new Blob([`﻿${csvDziennika(filtruj(wpisy, filtr))}`], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'dziennik-too.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
  });
  // Kontrakt nie eksponuje zdarzeń „audit.entry”/„memory.changed” do klienta — dziennik odświeża się ręcznie (przycisk).
  void wczytaj();
  return () => { aktywny = false; };
}
