// Ustawienia: poziom autonomii (GET/PUT /api/autonomia), wygląd, to urządzenie (odcisk klucza, usunięcie lokalne).
import type { AutonomyList, AutonomySetting } from '@danaco-too/contract';
import { BladRdzenia } from '../core/klient.ts';
import { odcisk } from '../core/podpis.ts';
import { esc, ikona } from './html.ts';
import { przelaczMotyw } from './motyw.ts';
import type { Aplikacja } from './typy.ts';

const POZIOMY = [
  { poziom: 0, nazwa: 'Wył.', opis: 'Tylko podsumowanie' },
  { poziom: 1, nazwa: 'Zatwierdzam', opis: 'Projekt do zatwierdzenia jednym dotknięciem (domyślny)' },
  { poziom: 2, nazwa: 'Reguły', opis: 'Automatycznie według reguł, okien godzin i limitów' },
  { poziom: 3, nazwa: 'Pełna', opis: 'Dla wskazanych kontaktów; wymaga potwierdzenia biometrycznego na telefonie' },
];

export function montujUstawienia(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  const pelne = aplikacja.tozsamosc?.poziom === 'full';
  korzen.innerHTML = `
    <div class="too-nag"><h2>Ustawienia</h2></div>
    <div class="too-tresc" id="ustawienia">
      <section class="too-karta" aria-labelledby="h-autonomia"><h3 id="h-autonomia">${ikona('decyzja', true)} Autonomia odpowiedzi</h3>
        <p>Jak samodzielnie Too może odpowiadać w imieniu Danaco Official. Reguły zabronione w kodzie rdzenia (np. finanse) nie mogą zostać poluzowane.</p>
        ${pelne ? '' : `<div class="too-info" role="note">${ikona('uwaga')}<div>Podgląd poziomów<br><span>Ta przeglądarka ma poziom „browser”. Zmiany autonomii wykonuje sparowany telefon lub komputer; tutaj ustawienia są tylko do odczytu.</span></div></div>`}
        <div id="autonomia" aria-live="polite" aria-busy="true"><div class="too-szk" style="width:60%"></div></div></section>
      <section class="too-karta" aria-labelledby="h-wyglad"><h3 id="h-wyglad">${ikona('motyw', true)} Wygląd</h3>
        <div class="too-seg" role="group" aria-label="Motyw">
          <button type="button" data-motyw="dark" aria-pressed="${document.documentElement.classList.contains('dark')}">Ciemny</button>
          <button type="button" data-motyw="light" aria-pressed="${!document.documentElement.classList.contains('dark')}">Jasny</button></div></section>
      <section class="too-karta" aria-labelledby="h-urzadzenie"><h3 id="h-urzadzenie">${ikona('tarcza', true)} To urządzenie</h3>
        <div class="too-met"><span>Nazwa</span><b>${esc(aplikacja.tozsamosc?.nazwa ?? '–')}</b></div>
        <div class="too-met"><span>Poziom zaufania</span><b>${esc(aplikacja.tozsamosc?.poziom ?? '–')}</b></div>
        <div class="too-met"><span>Odcisk klucza</span><b id="odcisk">…</b></div>
        <small>Klucz prywatny jest niewyeksportowywalny i zostaje w tej przeglądarce. Odwołać urządzenie może Danaco Official po stronie rdzenia.</small>
        <div class="too-rzad"><button class="too-btn too-btn--blad" type="button" data-akcja="zapomnij">${ikona('kosz', true)}Usuń z tej przeglądarki</button></div>
        <div class="too-karta" id="potwierdzenie" hidden role="alertdialog" aria-label="Potwierdź usunięcie urządzenia"><h3>Usunąć to urządzenie z przeglądarki?</h3>
          <p>Klucz zostanie skasowany lokalnie. Aby wrócić, potrzebny będzie nowy kod parowania od Danaco Official.</p>
          <div class="too-rzad"><button class="too-btn too-btn--blad" type="button" data-akcja="zapomnij-tak">Usuń</button><button class="too-btn" type="button" data-akcja="zapomnij-nie">Anuluj</button></div></div></section>
    </div>`;
  const blok = korzen.querySelector<HTMLElement>('#autonomia')!;
  let aktywny = true;

  void odcisk(aplikacja.tozsamosc?.kluczPubliczny ?? '').then((o) => { const el = korzen.querySelector('#odcisk'); if (el) el.textContent = o || '–'; }).catch(() => undefined);

  function wiersz(u: { category: string; level: number; lockedMaxLevel: number; description: string }, domyslna: boolean): string {
    const id = `aut-${u.category === '*' ? 'domyslna' : u.category}`;
    return `<div class="too-prz" style="flex-direction:column;align-items:stretch;gap:8px;cursor:default">
      <div class="too-rzad too-rzad--r"><label class="too-wt" for="${esc(id)}"><b>${esc(domyslna ? 'Poziom domyślny' : u.category)}</b><small>${esc(u.description)}</small></label>
        ${u.lockedMaxLevel === 0 ? '<span class="too-plak too-plak--blad">Zablokowana w kodzie</span>' : ''}</div>
      <div class="too-seg" role="group" id="${esc(id)}" aria-label="Poziom autonomii: ${esc(u.category)}">
        ${POZIOMY.map((p) => `<button type="button" data-kategoria="${esc(u.category)}" data-poziom="${p.poziom}" aria-pressed="${u.level === p.poziom}" title="${esc(p.opis)}"${!pelne || p.poziom > u.lockedMaxLevel || p.poziom === 3 ? ' disabled' : ''}><b>${p.poziom}</b>${esc(p.nazwa)}</button>`).join('')}
      </div></div>`;
  }

  function rysuj(a: AutonomyList): void {
    const lista: AutonomySetting[] = a.items;
    blok.innerHTML = `${wiersz({ category: '*', level: a.defaultLevel, lockedMaxLevel: 3, description: 'Dla kategorii bez własnego ustawienia' }, true)}${lista.map((u) => wiersz(u, false)).join('')}
      <small>Poziom 3 jest niedostępny w przeglądarce: jego włączenie to działanie krytyczne z potwierdzeniem biometrycznym na telefonie.</small>`;
    blok.setAttribute('aria-busy', 'false');
  }

  async function wczytaj(): Promise<void> {
    try {
      const a = await aplikacja.klient.autonomia();
      if (aktywny) rysuj(a);
    } catch (blad) {
      if (!aktywny) return;
      const offline = blad instanceof BladRdzenia && blad.offline;
      blok.innerHTML = `<div class="too-blad" role="alert">${ikona('uwaga')}<div>${offline ? 'Brak połączenia z rdzeniem' : esc(blad instanceof Error ? blad.message : 'Nie udało się pobrać ustawień')}<br><span>Spróbuj ponownie za chwilę.</span></div></div><div><button class="too-btn" data-akcja="ponow">Spróbuj ponownie</button></div>`;
      blok.setAttribute('aria-busy', 'false');
    }
  }

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const przycisk = cel.closest<HTMLButtonElement>('[data-kategoria]');
    if (przycisk && !przycisk.disabled) {
      const kategoria = przycisk.dataset['kategoria']!;
      const poziom = Number(przycisk.dataset['poziom']);
      przycisk.classList.add('is-load');
      void aplikacja.klient.ustawAutonomie(kategoria, poziom).then(() => { aplikacja.toast('Zapisano poziom autonomii.'); return wczytaj(); })
        .catch((e) => { przycisk.classList.remove('is-load'); aplikacja.toast(e instanceof Error ? e.message : 'Nie udało się zapisać.', 'blad'); void wczytaj(); });
      return;
    }
    const motyw = cel.closest<HTMLElement>('[data-motyw]');
    if (motyw) {
      const chce = motyw.dataset['motyw'];
      const jestCiemny = document.documentElement.classList.contains('dark');
      if ((chce === 'dark') !== jestCiemny) przelaczMotyw();
      const ciemny = document.documentElement.classList.contains('dark');
      for (const b of korzen.querySelectorAll<HTMLElement>('[data-motyw]')) b.setAttribute('aria-pressed', String((b.dataset['motyw'] === 'dark') === ciemny));
      return;
    }
    const akcja = cel.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    const potw = korzen.querySelector<HTMLElement>('#potwierdzenie')!;
    if (akcja === 'zapomnij') potw.hidden = false;
    if (akcja === 'zapomnij-nie') potw.hidden = true;
    if (akcja === 'zapomnij-tak') void aplikacja.zapomnijUrzadzenie();
    if (akcja === 'ponow') void wczytaj();
  });
  void wczytaj();
  return () => { aktywny = false; };
}
