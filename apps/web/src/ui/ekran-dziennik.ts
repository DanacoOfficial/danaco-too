// Dziennik działań (makieta too-12): oś czasu (telefon) i tabela (komputer) z wpisami audytu rdzenia (GET /api/audyt), cofnięcie, eksport CSV.
import type { AuditEntry } from '@danaco-too/contract';
import { BladRdzenia } from '../core/klient.ts';
import { czasWzgledny, dataKrotka, esc, ikona, komunikatBledu, plakietka, stanPusty, stanSzkieletu } from './html.ts';
import type { Aplikacja } from './typy.ts';

type Filtr = 'wszystko' | 'cofniecie' | 'bledy';

const NAZWY: Record<string, { opis: string; ikona: string }> = {
  'chat.message': { opis: 'Wiadomość w rozmowie', ikona: 'rozmowa' },
  'conversation.create': { opis: 'Założono rozmowę', ikona: 'rozmowa' },
  'memory.write': { opis: 'Zapisano do pamięci', ikona: 'pamiec' },
  'memory.update': { opis: 'Poprawiono wpis pamięci', ikona: 'pamiec' },
  'memory.delete': { opis: 'Usunięto wpis pamięci', ikona: 'pamiec' },
  'memory.delete_hard': { opis: 'Usunięto wpis pamięci (twardo)', ikona: 'kosz' },
  'device.register': { opis: 'Zarejestrowano urządzenie', ikona: 'przegladarka' },
  'device.revoke': { opis: 'Odwołano urządzenie', ikona: 'tarcza' },
  'queue.approve': { opis: 'Zatwierdzono zadanie', ikona: 'ok' },
  'queue.reject': { opis: 'Odrzucono zadanie', ikona: 'zamknij' },
  'agents.start': { opis: 'Uruchomiono agenta', ikona: 'agent' },
  'agents.stop': { opis: 'Zatrzymano agenta', ikona: 'stop' },
  'autonomy.update': { opis: 'Zmieniono poziom autonomii', ikona: 'decyzja' },
  'access.add': { opis: 'Dodano dostęp do sejfu', ikona: 'klodka' },
  'access.revoke': { opis: 'Odwołano dostęp', ikona: 'klodka' },
  'access.check': { opis: 'Sprawdzono dostęp', ikona: 'klodka' },
  'credential.use': { opis: 'Użyto dostępu', ikona: 'klodka' },
  'mail.sync': { opis: 'Odświeżono pocztę', ikona: 'wiadomosc' },
  'mail.draft': { opis: 'Przygotowano szkic odpowiedzi', ikona: 'edytuj' },
  'audit.undo': { opis: 'Cofnięto działanie', ikona: 'start' },
};

export function opisCzynnosci(akcja: string): { opis: string; ikona: string } {
  return NAZWY[akcja] ?? { opis: akcja, ikona: 'dziennik' };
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
  const komorka = (v: unknown): string => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return ['id,czas,aktor,czynnosc,poziom,wynik', ...wpisy.map((w) => [w.id, w.ts, w.actor, w.action, w.level, w.result].map(komorka).join(','))].join('\n');
}

function akcjaCofniecia(w: AuditEntry): string {
  if (w.undoable) return `<button class="app-akcja" type="button" data-cofnij="${w.id}">Cofnij</button>`;
  return '<span class="app-akcja app-akcja--brak">Nie do cofnięcia</span>';
}

function pozycjaOsi(w: AuditEntry): string {
  const n = opisCzynnosci(w.action);
  return `<div class="too-os-czasu__poz" data-wpis="${w.id}"><span class="too-os-czasu__czas">${esc(czasWzgledny(w.ts))}</span>
    <span class="too-os-czasu__kropka ${czyBlad(w) ? 'too-os-czasu__kropka--blad' : 'too-os-czasu__kropka--ok'}">${ikona(n.ikona, true)}</span>
    <div><div class="app-dz__tytul">${esc(n.opis)}${akcjaCofniecia(w)}</div><div class="too-lista__opis too-dz">${esc(w.action)} · ${esc(w.actor)} · ${esc(w.result)}</div></div></div>`;
}

function wierszTabeli(w: AuditEntry): string {
  const n = opisCzynnosci(w.action);
  return `<tr data-wpis="${w.id}"><td class="too-mono">${esc(dataKrotka(w.ts))}</td><td>${esc(n.opis)}</td><td class="too-dz">${esc(w.action)} · ${esc(w.actor)}</td><td>${esc(w.level)}</td>
    <td>${czyBlad(w) ? plakietka('blad', w.result) : plakietka('ok', 'Gotowe')}</td><td>${akcjaCofniecia(w)}</td></tr>`;
}

export function montujDziennik(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>Dziennik działań</h2><div class="too-ekran-glowa__koniec">
      <button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="csv">${ikona('plik', true)}Eksport CSV</button>
      <button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" aria-label="Odśwież dziennik">Odśwież</button></div></div>
    <div class="app-tresc">
      <div class="too-zakladki" role="group" aria-label="Filtr">
        <button type="button" data-filtr="wszystko" aria-pressed="true">Wszystko</button>
        <button type="button" data-filtr="cofniecie" aria-pressed="false">Do cofnięcia</button>
        <button type="button" data-filtr="bledy" aria-pressed="false">Błędy</button></div>
      <div id="zawartosc" aria-live="polite" aria-busy="true"></div></div>`;
  const zawartosc = korzen.querySelector<HTMLElement>('#zawartosc')!;
  let aktywny = true;
  let wpisy: AuditEntry[] = [];
  let filtr: Filtr = 'wszystko';

  function rysuj(): void {
    const lista = filtruj(wpisy, filtr);
    zawartosc.innerHTML = lista.length === 0
      ? stanPusty('dziennik', wpisy.length === 0 ? 'Dziennik pusty' : 'Brak wpisów w tym filtrze', wpisy.length === 0 ? 'Czynności asystenta pojawią się tutaj.' : 'Zmień filtr, aby zobaczyć inne wpisy.')
      : `<div class="app-dz-os too-os-czasu too-sekwencja">${lista.map(pozycjaOsi).join('')}</div>
         <div class="too-karta app-dz-tabela" style="padding:4px 8px"><table class="app-tabela"><thead><tr><th>Czas</th><th>Czynność</th><th>Szczegóły</th><th>Poziom</th><th>Stan</th><th></th></tr></thead><tbody>${lista.map(wierszTabeli).join('')}</tbody></table></div>`;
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
      const offline = blad instanceof BladRdzenia && blad.offline;
      zawartosc.innerHTML = komunikatBledu(offline ? 'Brak połączenia z rdzeniem' : (blad instanceof Error ? blad.message : 'Nie udało się pobrać dziennika'), 'Spróbuj ponownie za chwilę.', 'odswiez');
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
        .then(() => { aplikacja.toast('Cofnięto. Wpis dopisany do dziennika.'); return wczytaj(); })
        .catch((e) => { cofnij.removeAttribute('disabled'); aplikacja.toast(e instanceof Error ? e.message : 'Nie udało się cofnąć.', 'blad'); });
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
  const wypisz = aplikacja.nasluchuj((k) => { if (k.type === 'audit.entry' || k.type === 'memory.changed') void wczytaj(); });
  void wczytaj();
  return () => { aktywny = false; wypisz(); };
}
