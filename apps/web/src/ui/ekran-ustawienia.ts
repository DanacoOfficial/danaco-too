// Ustawienia (makieta too-11): grupy w pasku bocznym — Wygląd, Autonomia, Dostępy, Urządzenia. Dostępy: ekran-dostepy.ts.
import type { AutonomyList, DeviceInfo } from '@danaco-too/contract';
import { BladRdzenia } from '../core/klient.ts';
import { odcisk } from '../core/podpis.ts';
import { montujDostepy } from './ekran-dostepy.ts';
import { czasWzgledny, esc, ikona, komunikatBledu, plakietka, stanSzkieletu } from './html.ts';
import { ustawOgraniczRuch, ustawRozmiarTekstu, ustawWybor, wczytajOgraniczRuch, wczytajRozmiarTekstu, wczytajWybor, type WyborMotywu } from './motyw.ts';
import type { Aplikacja } from './typy.ts';

const GRUPY = [
  { klucz: 'wyglad', nazwa: 'Wygląd', ikona: 'ksiezyc', opis: 'Motyw, tekst, ruch' },
  { klucz: 'autonomia', nazwa: 'Autonomia', ikona: 'decyzja', opis: 'Poziomy i kategorie' },
  { klucz: 'dostepy', nazwa: 'Dostępy', ikona: 'klodka', opis: 'Sejf poświadczeń asystenta' },
  { klucz: 'urzadzenia', nazwa: 'Urządzenia', ikona: 'telefon', opis: 'Klucze i odwołanie' },
] as const;
type Grupa = (typeof GRUPY)[number]['klucz'];

const POZIOMY = [
  { poziom: 0, nazwa: 'Wył.', opis: 'Tylko podsumowanie' },
  { poziom: 1, nazwa: 'Projekt', opis: 'Projekt do zatwierdzenia jednym dotknięciem (domyślny)' },
  { poziom: 2, nazwa: 'Reguły', opis: 'Automatycznie według reguł, okien godzin i limitów' },
  { poziom: 3, nazwa: 'Pełna', opis: 'Dla wskazanych kontaktów; wymaga potwierdzenia biometrycznego na telefonie' },
];

const MOTYWY: { wybor: WyborMotywu; nazwa: string; tlo: string; linia: string }[] = [
  { wybor: 'light', nazwa: 'Jasny', tlo: '#F9FAFE', linia: '#E0E3EC' },
  { wybor: 'dark', nazwa: 'Ciemny', tlo: '#0D0F17', linia: '#292C37' },
  { wybor: 'system', nazwa: 'Systemowy', tlo: 'linear-gradient(90deg,#F9FAFE 50%,#0D0F17 50%)', linia: '#9A9EA9' },
];

export function grupaZPodsciezki(podsciezka: string): Grupa {
  const k = podsciezka.split('/')[0];
  return (GRUPY.find((g) => g.klucz === k)?.klucz ?? 'wyglad') as Grupa;
}

export function montujUstawienia(aplikacja: Aplikacja, korzen: HTMLElement, podsciezka = ''): () => void {
  const grupa = grupaZPodsciezki(podsciezka);
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>Ustawienia</h2></div>
    <div class="app-ustawienia">
      <nav class="app-ustawienia__nav" aria-label="Grupy ustawień">${GRUPY.map((g) =>
        `<a class="too-boczny__poz" href="#/ustawienia/${g.klucz}"${g.klucz === grupa ? ' aria-current="page"' : ''}>${ikona(g.ikona)}${esc(g.nazwa)}</a>`).join('')}</nav>
      <div class="app-ustawienia__tresc app-tresc" id="grupa" aria-live="polite"></div>
    </div>`;
  const kontener = korzen.querySelector<HTMLElement>('#grupa')!;
  let aktywny = true;
  let odmontujPodrzedny: (() => void) | undefined;

  const pelne = (): boolean => aplikacja.tozsamosc?.poziom === 'full';

  // --- Wygląd ---
  function rysujWyglad(): void {
    const wybor = wczytajWybor();
    kontener.innerHTML = `
      <h3 class="app-ustawienia__tytul">Wygląd</h3>
      <div><div class="too-nadtytul" style="margin-bottom:8px">Motyw</div>
        <div class="app-motywy" role="radiogroup" aria-label="Motyw">${MOTYWY.map((m) => `
          <button type="button" class="app-motyw" role="radio" aria-checked="${m.wybor === wybor}" data-motyw="${m.wybor}" tabindex="${m.wybor === wybor ? 0 : -1}">
            <span class="app-motyw__mini" style="background:${m.tlo}"><i style="background:${m.linia};width:60%"></i><i style="background:#754DF7;width:40%;margin-left:auto"></i><i style="background:${m.linia};width:70%"></i></span>${esc(m.nazwa)}</button>`).join('')}</div></div>
      <div class="too-karta app-karta-mala">
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">Rozmiar tekstu</div><div class="too-lista__opis">Do 200 %</div></div>
          <input class="app-suwak" id="rozmiar-tekstu" type="range" min="100" max="200" step="10" value="${wczytajRozmiarTekstu()}" aria-label="Rozmiar tekstu" style="width:200px"></div>
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">Ogranicz ruch</div><div class="too-lista__opis">Wyłącza animacje i pulsowanie</div></div>
          <button class="too-przelacznik" type="button" role="switch" aria-checked="${wczytajOgraniczRuch()}" aria-label="Ogranicz ruch" data-akcja="ruch"></button></div>
      </div>`;
  }

  // --- Autonomia ---
  function wierszAutonomii(u: { category: string; level: number; lockedMaxLevel: number; description: string }, domyslna: boolean): string {
    const id = `aut-${u.category === '*' ? 'domyslna' : u.category}`;
    return `<div class="app-kategoria">
      <div class="app-kategoria__glowa"><label for="${esc(id)}">${esc(domyslna ? 'Poziom domyślny' : u.category)}</label><span>${u.lockedMaxLevel === 0 ? `${ikona('klodka', true)} Zablokowana w kodzie` : esc(u.description)}</span></div>
      <div class="too-poziomy" role="group" id="${esc(id)}" aria-label="Poziom autonomii: ${esc(u.category)}">
        ${POZIOMY.map((p) => `<button type="button" data-kategoria="${esc(u.category)}" data-poziom="${p.poziom}" aria-pressed="${u.level === p.poziom}" title="${esc(p.opis)}"${!pelne() || p.poziom > u.lockedMaxLevel || p.poziom === 3 ? ' disabled' : ''}><b>${p.poziom}</b>${esc(p.nazwa)}</button>`).join('')}
      </div></div>`;
  }

  async function rysujAutonomie(): Promise<void> {
    kontener.innerHTML = `<h3 class="app-ustawienia__tytul">Autonomia odpowiedzi</h3>
      <p class="app-meta">Jak samodzielnie Too może odpowiadać w imieniu Danaco Official. Reguły zabronione w kodzie rdzenia (np. finanse) nie mogą zostać poluzowane.</p>
      ${pelne() ? '' : `<div class="too-komunikat" role="note">${ikona('info')}<div><div class="too-komunikat__tytul">Podgląd poziomów</div><div class="too-komunikat__opis">Ta przeglądarka ma poziom „browser”. Zmiany autonomii wykonuje sparowany telefon lub komputer; tutaj ustawienia są tylko do odczytu.</div></div></div>`}
      <div id="autonomia" aria-live="polite" aria-busy="true">${stanSzkieletu()}</div>`;
    const blok = kontener.querySelector<HTMLElement>('#autonomia')!;
    try {
      const a: AutonomyList = await aplikacja.klient.autonomia();
      if (!aktywny || !blok.isConnected) return;
      blok.innerHTML = `<div class="too-karta app-karta-mala">${wierszAutonomii({ category: '*', level: a.defaultLevel, lockedMaxLevel: 3, description: 'Dla kategorii bez własnego ustawienia' }, true)}${a.items.map((u) => wierszAutonomii(u, false)).join('')}</div>
        <p class="app-meta" style="margin-top:8px">Poziom 3 jest niedostępny w przeglądarce: jego włączenie to działanie krytyczne z potwierdzeniem biometrycznym na telefonie.</p>`;
    } catch (blad) {
      if (!aktywny || !blok.isConnected) return;
      const offline = blad instanceof BladRdzenia && blad.offline;
      blok.innerHTML = komunikatBledu(offline ? 'Brak połączenia z rdzeniem' : (blad instanceof Error ? blad.message : 'Nie udało się pobrać ustawień'), 'Spróbuj ponownie za chwilę.', 'ponow-autonomia');
    }
    blok.setAttribute('aria-busy', 'false');
  }

  // --- Urządzenia ---
  async function rysujUrzadzenia(): Promise<void> {
    kontener.innerHTML = `<h3 class="app-ustawienia__tytul">Urządzenia</h3>
      <div id="lista-urzadzen" aria-busy="true">${stanSzkieletu()}</div>
      <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:8px">To urządzenie</div>
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">Nazwa</div></div><b>${esc(aplikacja.tozsamosc?.nazwa ?? '–')}</b></div>
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">Poziom zaufania</div></div><b id="poziom-urzadzenia">${esc(aplikacja.tozsamosc?.poziom ?? '–')}</b></div>
        <div class="too-wiersz-ustawien"><div class="too-wiersz-ustawien__tekst"><div class="too-lista__tytul">Odcisk klucza</div><div class="too-lista__opis">Klucz prywatny jest niewyeksportowywalny i zostaje w tej przeglądarce.</div></div><b class="too-mono" id="odcisk">…</b></div>
        <div style="margin-top:8px"><button class="too-btn too-btn--usun too-btn--maly" type="button" data-akcja="zapomnij">${ikona('kosz', true)}Usuń z tej przeglądarki</button></div>
        <div class="too-szklo app-dialog" id="potwierdzenie" hidden role="alertdialog" aria-labelledby="zap-t"><h3 id="zap-t">Usunąć to urządzenie z przeglądarki?</h3>
          <p>Klucz zostanie skasowany lokalnie. Aby wrócić, potrzebny będzie nowy kod parowania od Danaco Official.</p>
          <div class="app-przyciski"><button class="too-btn app-usun-tak" type="button" data-akcja="zapomnij-tak" style="flex:1">Usuń</button><button class="too-btn too-btn--wtorny" type="button" data-akcja="zapomnij-nie" style="flex:1">Anuluj</button></div></div></div>`;
    void odcisk(aplikacja.tozsamosc?.kluczPubliczny ?? '').then((o) => { const el = kontener.querySelector('#odcisk'); if (el) el.textContent = o || '–'; }).catch(() => undefined);
    const blok = kontener.querySelector<HTMLElement>('#lista-urzadzen')!;
    try {
      const wynik = await aplikacja.klient.urzadzenia();
      if (!aktywny || !blok.isConnected) return;
      const ikonaTypu = (d: DeviceInfo): string => (d.deviceType === 'android' ? 'telefon' : d.deviceType === 'windows' ? 'monitor' : 'przegladarka');
      blok.innerHTML = `<div class="too-karta app-karta-lista"><div class="too-lista">${wynik.items.map((d) => `
        <div class="too-lista__poz"><span class="too-ikona-tlo${d.deviceId === aplikacja.tozsamosc?.deviceId ? ' too-ikona-tlo--too' : ''}">${ikona(ikonaTypu(d))}</span>
          <div><div class="too-lista__tytul">${esc(d.name)}</div><div class="too-lista__opis">${d.revokedAt ? 'Odwołane' : `Aktywne ${esc(czasWzgledny(d.lastSeen ?? d.createdAt))}`} · poziom ${esc(d.level)}</div></div>
          <div class="too-lista__koniec">${d.deviceId === aplikacja.tozsamosc?.deviceId ? plakietka('too', 'Ta przeglądarka') : d.revokedAt ? plakietka('', 'Odwołane') : plakietka('ok', 'Aktywne')}</div></div>`).join('')}</div></div>
        <p class="app-meta">Odwołanie urządzenia to działanie krytyczne — wykonuje je Danaco Official na telefonie lub komputerze albo poleceniem <code class="too-mono">admin revoke</code>.</p>`;
    } catch (blad) {
      if (!aktywny || !blok.isConnected) return;
      blok.innerHTML = komunikatBledu(blad instanceof Error ? blad.message : 'Nie udało się pobrać urządzeń', 'Spróbuj ponownie za chwilę.', 'ponow-urzadzenia');
    }
    blok.setAttribute('aria-busy', 'false');
  }

  function rysuj(): void {
    odmontujPodrzedny?.();
    odmontujPodrzedny = undefined;
    switch (grupa) {
      case 'wyglad': rysujWyglad(); break;
      case 'autonomia': void rysujAutonomie(); break;
      case 'dostepy': odmontujPodrzedny = montujDostepy(aplikacja, kontener); break;
      case 'urzadzenia': void rysujUrzadzenia(); break;
    }
  }

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const przycisk = cel.closest<HTMLButtonElement>('[data-kategoria]');
    if (przycisk && !przycisk.disabled) {
      const kategoria = przycisk.dataset['kategoria']!;
      const poziom = Number(przycisk.dataset['poziom']);
      void aplikacja.klient.ustawAutonomie(kategoria, poziom).then(() => { aplikacja.toast('Zapisano poziom autonomii.'); return rysujAutonomie(); })
        .catch((e) => { aplikacja.toast(e instanceof Error ? e.message : 'Nie udało się zapisać.', 'blad'); void rysujAutonomie(); });
      return;
    }
    const motyw = cel.closest<HTMLElement>('[data-motyw]');
    if (motyw) {
      ustawWybor(motyw.dataset['motyw'] as WyborMotywu);
      for (const b of korzen.querySelectorAll<HTMLElement>('[data-motyw]')) {
        const wybrany = b === motyw;
        b.setAttribute('aria-checked', String(wybrany));
        b.tabIndex = wybrany ? 0 : -1;
      }
      return;
    }
    const akcja = cel.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    const potw = kontener.querySelector<HTMLElement>('#potwierdzenie');
    if (akcja === 'ruch') {
      const el = cel.closest<HTMLElement>('[data-akcja=ruch]')!;
      const nowy = el.getAttribute('aria-checked') !== 'true';
      el.setAttribute('aria-checked', String(nowy));
      ustawOgraniczRuch(nowy);
    }
    if (akcja === 'zapomnij' && potw) potw.hidden = false;
    if (akcja === 'zapomnij-nie' && potw) potw.hidden = true;
    if (akcja === 'zapomnij-tak') void aplikacja.zapomnijUrzadzenie();
    if (akcja === 'ponow-autonomia') void rysujAutonomie();
    if (akcja === 'ponow-urzadzenia') void rysujUrzadzenia();
  });
  korzen.addEventListener('input', (z) => {
    const el = z.target as HTMLInputElement;
    if (el.id === 'rozmiar-tekstu') ustawRozmiarTekstu(Number(el.value));
  });

  rysuj();
  return () => { aktywny = false; odmontujPodrzedny?.(); };
}
