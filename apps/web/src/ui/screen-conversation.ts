// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Ekran rozmowy (makieta too-02 A): wątek, odpowiedź strumieniowana z kursorem laguny, pole wiadomości ze szkła, panel „Teraz”.
import type { OrderInfo } from '@danaco-too/contract';
import type { Dymek } from '../core/conversation.ts';
import { esc, ikona, plakietka, dataKrotka } from './html.ts';
import { pojawienie, pojawienieKarty, sygnalBledu } from './motion.ts';
import type { Aplikacja } from './types.ts';
import { liczebnik, t, TEKST } from '../text/pl.ts';

const T = TEKST.rozmowa;
const PODPOWIEDZI = T.podpowiedzi;

const trescOdpowiedzi = (d: Dymek): string => d.tekst || (d.stan === 'failed' ? '' : '…');

/** Najmniejszy zestaw operacji na węźle dymka i kontenerze wątku (prawdziwy DOM albo atrapa w testach). */
export interface WezelDymka {
  replaceWith(nowy: WezelDymka): void;
  querySelector(selektor: string): { textContent: string | null } | null;
}
export interface KontenerWatku {
  append(...wezly: WezelDymka[]): void;
  replaceChildren(...wezly: WezelDymka[]): void;
  setAttribute(nazwa: string, wartosc: string): void;
}
/** Stan synchronizacji wątku: węzły dymków po identyfikatorze, kolejność i znacznik stanu pustego. */
export interface StanWatku {
  wpisy: Map<string, { wezel: WezelDymka; html: string; szkielet: string }>;
  kolejnosc: string[];
  pusty: boolean;
}
export const nowyStanWatku = (): StanWatku => ({ wpisy: new Map(), kolejnosc: [], pusty: false });

/**
 * Aktualizuje region `role=log` bez przebudowy całości: zmieniony dymek dostaje nową treść (odpowiedź w toku — sam
 * `textContent`) albo jest podmieniany, nowe dymki są dopisywane przez `append`. Dzięki temu czytnik ekranu nie
 * odczytuje wątku od początku, a zaznaczenie tekstu i pozycja przewinięcia w pozostałych dymkach zostają.
 * Zwraca węzły dopisane w tym wywołaniu (do animacji wejścia). Trwająca odpowiedź ustawia `aria-busy=true`.
 */
export function synchronizujDymki(wat: KontenerWatku, dymki: Dymek[], stan: StanWatku, utworz: (html: string) => WezelDymka, pustyHtml: string): WezelDymka[] {
  const ostatni = dymki[dymki.length - 1];
  wat.setAttribute('aria-busy', String(ostatni?.rola === 'assistant' && ostatni.stan === 'strumien'));
  if (dymki.length === 0) {
    if (!stan.pusty) wat.replaceChildren(utworz(pustyHtml));
    stan.wpisy.clear();
    stan.kolejnosc = [];
    stan.pusty = true;
    return [];
  }
  const ids = dymki.map((d) => d.id);
  const przedrostek = !stan.pusty && stan.kolejnosc.length <= ids.length && stan.kolejnosc.every((id, i) => id === ids[i]);
  if (!przedrostek) { wat.replaceChildren(); stan.wpisy.clear(); stan.kolejnosc = []; }
  stan.pusty = false;
  const nowe: WezelDymka[] = [];
  for (const d of dymki) {
    const html = dymekHtml(d);
    const szkielet = d.rola === 'assistant' ? dymekHtml({ ...d, tekst: '' }) : html;
    const wpis = stan.wpisy.get(d.id);
    if (!wpis) {
      const wezel = utworz(html);
      wat.append(wezel);
      stan.wpisy.set(d.id, { wezel, html, szkielet });
      nowe.push(wezel);
    } else if (wpis.html !== html) {
      const miejsce = d.rola === 'assistant' && wpis.szkielet === szkielet ? wpis.wezel.querySelector('.app-tekst-odpowiedzi') : null;
      if (miejsce) {
        miejsce.textContent = trescOdpowiedzi(d);
      } else {
        const wezel = utworz(html);
        wpis.wezel.replaceWith(wezel);
        wpis.wezel = wezel;
      }
      wpis.html = html;
      wpis.szkielet = szkielet;
    }
  }
  stan.kolejnosc = ids;
  return nowe;
}

function utworzWezel(html: string): WezelDymka {
  const szablon = document.createElement('template');
  szablon.innerHTML = html.trim();
  return szablon.content.firstElementChild as unknown as WezelDymka;
}

function dymekHtml(d: Dymek): string {
  if (d.rola === 'user') {
    let status = '';
    if (d.stan === 'wysylanie') status = `<span>${esc(T.wysylanie)}</span>`;
    if (d.stan === 'blad') status = `<span>${esc(T.niewyslano)}</span><button type="button" class="too-btn too-btn--cichy too-btn--maly app-ponow" data-ponow="${esc(d.id)}">${esc(T.wyslijPonownie)}</button>`;
    return `<div class="too-wiad too-wiad--uz" data-dymek="${esc(d.id)}"><div class="too-wiad__dymek">${esc(d.tekst)}<div class="too-wiad__meta">${esc(d.czas)}${status}</div></div></div>`;
  }
  const trwa = d.stan === 'strumien';
  let uwaga = '';
  if (d.stan === 'interrupted') uwaga = `<span>${esc(T.przerwana)}</span>`;
  if (d.stan === 'failed') uwaga = `<span class="app-blad-tekst">${ikona('uwaga', true)} ${esc(T.przerwanaBledem)}</span>`;
  const tresc = trescOdpowiedzi(d);
  return `<div class="too-wiad too-wiad--as" data-dymek="${esc(d.id)}"><span class="too-awatar"><img src="/logo/too-symbol.svg" alt=""></span><div class="too-wiad__dymek"><span class="app-tekst-odpowiedzi${trwa ? ' too-kursor' : ''}">${esc(tresc)}</span><div class="too-wiad__meta"><span>${esc(trwa ? T.pisze : d.czas)}</span>${uwaga}</div></div></div>`;
}

export function montujRozmowe(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  const ostatnia = aplikacja.ostatnieRozmowy.find((r) => r.conversationId === aplikacja.rozmowa.rozmowaId);
  korzen.innerHTML = `
    <section class="app-rozmowa" aria-label="${esc(T.aria)}">
      <div class="app-rozmowa__glowa"><div><h2 id="tytul-rozmowy">${esc(ostatnia?.title || T.nowa)}</h2><p id="opis-rozmowy"></p></div>
        <div class="app-rozmowa__akcje"><button class="too-btn too-btn--cichy too-btn--ikona too-btn--maly" type="button" data-akcja="nowa" aria-label="${esc(T.nowa)}" title="${esc(T.nowa)}">${ikona('plus', true)}</button></div></div>
      <div id="ostrzezenie"></div>
      <div class="app-watek too-watek" role="log" aria-live="polite" aria-label="${esc(T.aria)}" id="wat" tabindex="0"></div>
      <div class="app-kompozytor">
        <div class="app-podpowiedzi">${PODPOWIEDZI.map((p) => `<button class="too-chip" type="button" data-podpowiedz="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        <form class="too-kompozytor" id="formularz" autocomplete="off">
          <input id="pole" aria-label="${esc(T.poleAria)}" placeholder="${esc(T.polePodpowiedz)}" autocomplete="off" enterkeyhint="send">
          <button class="too-mikrofon" type="submit" aria-label="${esc(T.wyslij)}" id="wyslij">${ikona('wyslij')}</button>
        </form>
      </div>
    </section>`;
  const wat = korzen.querySelector<HTMLElement>('#wat')!;
  const pole = korzen.querySelector<HTMLInputElement>('#pole')!;
  const formularz = korzen.querySelector<HTMLFormElement>('#formularz')!;
  const ostrzezenie = korzen.querySelector<HTMLElement>('#ostrzezenie')!;
  const opis = korzen.querySelector<HTMLElement>('#opis-rozmowy')!;
  const tytul = korzen.querySelector<HTMLElement>('#tytul-rozmowy')!;

  function rysujStan(): void {
    ostrzezenie.innerHTML = aplikacja.polaczenie === 'offline'
      ? `<div class="app-ostrzezenie"><div class="too-komunikat too-komunikat--blad" role="alert">${ikona('chmura-wyl')}<div><div class="too-komunikat__tytul">${esc(T.offline.tytul)}</div><div class="too-komunikat__opis">${esc(T.offline.opis)}</div></div></div></div>`
      : '';
    const biezaca = aplikacja.ostatnieRozmowy.find((r) => r.conversationId === aplikacja.rozmowa.rozmowaId);
    tytul.textContent = biezaca?.title || (aplikacja.rozmowa.rozmowaId ? T.tytulDomyslny : T.nowa);
    const liczba = aplikacja.rozmowa.dymki.length;
    opis.textContent = liczba === 0 ? T.opisPusty : `${liczebnik(liczba, T.licznik)}${biezaca ? ` · ${dataKrotka(biezaca.updatedAt)}` : ''}`;
  }

  const stanWatku = nowyStanWatku();
  const PUSTY = `<div class="app-pusty">${ikona('rozmowa')}<h3>${esc(T.pustyTytul)}</h3><p>${esc(T.pustyOpis)}</p></div>`;

  function rysujDymki(): void {
    const przy = wat.scrollHeight - wat.scrollTop - wat.clientHeight < 80;
    const dymki = aplikacja.rozmowa.dymki;
    const wczesniej = narysowane;
    narysowane = dymki.length;
    const nowe = synchronizujDymki(wat as unknown as KontenerWatku, dymki, stanWatku, utworzWezel, PUSTY);
    if (przy || dymki.length <= 1) wat.scrollTop = wat.scrollHeight;
    // tylko nowe dymki dostają ruch (kolejne fragmenty strumienia odświeżają treść bez animacji)
    if (wczesniej >= 0 && dymki.length > wczesniej) nowe.slice(-(dymki.length - wczesniej)).forEach((el, i) => pojawienie(el as unknown as Element, i));
    rysujStan();
  }

  let narysowane = -1; // pierwszy rysunek ekranu: bez animacji dymków (ruch daje wejście ekranu)
  rysujDymki();
  const wypiszKoperty = aplikacja.nasluchuj((k) => {
    if (k.type === 'chat.chunk' || k.type === 'chat.end' || k.type === 'ui.rozmowa') rysujDymki();
  });
  const wypiszZmiany = aplikacja.naZmianie(rysujStan);

  formularz.addEventListener('submit', (z) => {
    z.preventDefault();
    const tekst = pole.value;
    if (!tekst.trim()) { sygnalBledu(pole); pole.focus(); return; }
    pole.value = '';
    void aplikacja.wyslijWiadomosc(tekst);
    pole.focus();
  });
  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const ponow = cel.closest<HTMLElement>('[data-ponow]');
    if (ponow) { void aplikacja.ponowWiadomosc(ponow.dataset['ponow']!); return; }
    const podpowiedz = cel.closest<HTMLElement>('[data-podpowiedz]');
    if (podpowiedz) { pole.value = podpowiedz.dataset['podpowiedz']!; pole.focus(); return; }
    if (cel.closest('[data-akcja=nowa]')) { aplikacja.nowaRozmowa(); pole.focus(); }
  });
  pole.focus();
  return () => { wypiszKoperty(); wypiszZmiany(); };
}

/** Panel „Teraz” po prawej (makieta too-02, kom-panel): agenci, rdzeń, karta decyzji. */
export function montujPanelTeraz(aplikacja: Aplikacja, panel: HTMLElement): () => void {
  const P = TEKST.teraz;
  let zlecenia: OrderInfo[] = [];
  let aktywny = true;
  let bylaDecyzja = false;
  function rysuj(): void {
    if (!aktywny) return;
    const m = aplikacja.migawka;
    const pracujace = zlecenia.filter((z) => z.state === 'running' || z.state === 'awaiting_decision').slice(0, 4);
    const agenci = pracujace.length === 0
      ? `<div class="too-lista__opis" style="padding:8px 2px">${esc(P.brakAgentow)}</div>`
      : pracujace.map((z) => `<div class="too-lista__poz"><span class="too-ikona-tlo${z.state === 'running' ? ' too-ikona-tlo--too' : ''}" style="width:30px;height:30px">${ikona('agent', true)}</span><div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(z.title || z.id)}</div><div class="too-lista__opis">${esc(z.role || '')}</div></div>${z.state === 'awaiting_decision' ? plakietka('decyzja', P.czeka) : plakietka('too', P.pracuje)}</div>`).join('');
    const decyzja = m && m.pendingDecisions > 0
      ? `<div class="too-decyzja"><div class="too-nadtytul" style="color:var(--too-decyzja-tekst)">${esc(P.decyzja)}</div><div class="too-decyzja__tytul" style="margin:4px 0 10px">${esc(aplikacja.pierwszaDecyzja?.title ?? t(P.oczekujace, { n: m.pendingDecisions }))}</div><button class="too-btn too-btn--decyzja too-btn--maly" type="button" data-akcja="decyzje">${esc(P.otworz)}</button></div>`
      : '';
    panel.innerHTML = `
      <h3 class="app-panel__tytul">${ikona('too', true)}${esc(P.tytul)}</h3>
      <div class="app-mini too-sekwencja"><div class="too-nadtytul">${esc(P.agenci)}</div><div class="too-lista">${agenci}</div></div>
      <div class="app-mini"><div class="too-nadtytul" style="margin-bottom:6px">${esc(P.serwer)}</div><div class="too-lista">
        <div class="too-lista__poz">${ikona('serwer', true)}<span class="too-lista__tytul">${esc(P.polaczenie)}</span><div class="too-lista__koniec">${aplikacja.polaczenie === 'ok' ? plakietka('ok', P.aktywne) : aplikacja.polaczenie === 'laczenie' ? plakietka('akcent', P.laczenie) : plakietka('blad', P.rozlaczono)}</div></div>
        <div class="too-lista__poz"><span class="too-lista__tytul">${esc(P.wersja)}</span><div class="too-lista__koniec too-num">${esc(aplikacja.wersjaRdzenia || '–')}</div></div>
        <div class="too-lista__poz"><span class="too-lista__tytul">${esc(P.rozmowy)}</span><div class="too-lista__koniec too-num">${m ? m.conversations : '–'}</div></div></div></div>
      ${decyzja}`;
    panel.querySelector('[data-akcja=decyzje]')?.addEventListener('click', () => aplikacja.idz('decyzje'));
    const karta = panel.querySelector('.too-decyzja');
    if (karta && !bylaDecyzja) pojawienieKarty(karta); // karta decyzji: sprężyste pojawienie tylko przy pierwszym pokazaniu
    bylaDecyzja = karta !== null;
  }
  async function wczytaj(): Promise<void> {
    try { zlecenia = (await aplikacja.klient.zlecenia()).items; } catch { zlecenia = []; }
    rysuj();
  }
  rysuj();
  void wczytaj();
  const wypiszZmiany = aplikacja.naZmianie(rysuj);
  const wypiszKoperty = aplikacja.nasluchuj((k) => { if (k.type === 'agents.state' || k.type === 'decisions.pending') void wczytaj(); });
  return () => { aktywny = false; wypiszZmiany(); wypiszKoperty(); };
}
