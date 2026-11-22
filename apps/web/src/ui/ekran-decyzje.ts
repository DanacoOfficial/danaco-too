// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Decyzje i agenci (makieta too-07): karty decyzji oczekujących/rozstrzygniętych, zlecenia agentów w tle. Rozstrzygnięcie zapada w sesji. Teksty: TEKST.decyzje.
import type { DecisionInfo, DecisionShown, OrderInfo } from '@danaco-too/contract';
import { t, TEKST } from '../tekst/pl.ts';
import { dataKrotka, esc, ikona, plakietka, stanPusty, stanSzkieletu, usd, type RodzajPlakietki } from './html.ts';
import { komunikatZBledu, tytulZBledu } from './tekst-html.ts';
import { pojawienieListy } from './ruch.ts';
import { licznikGeneracji } from './ekran-wiadomosci.ts';
import type { Aplikacja } from './typy.ts';

type Zakladka = 'oczekujace' | 'rozstrzygniete' | 'agenci';

const T = TEKST.decyzje;
const STANY_ZLECEN: Record<string, { tekst: string; rodzaj: RodzajPlakietki }> = {
  running: { tekst: T.stanyZlecen.running, rodzaj: 'too' },
  queued: { tekst: T.stanyZlecen.queued, rodzaj: '' },
  awaiting_decision: { tekst: T.stanyZlecen.awaiting_decision, rodzaj: 'decyzja' },
  completed: { tekst: T.stanyZlecen.completed, rodzaj: 'ok' },
  failed: { tekst: T.stanyZlecen.failed, rodzaj: 'blad' },
  cancelled: { tekst: T.stanyZlecen.cancelled, rodzaj: '' },
};

function kartaDecyzji(d: DecisionInfo, pokazano?: DecisionShown): string {
  const oczekuje = d.state === 'pending';
  const meta = [d.account, d.place, d.pointNr ? t(T.punkt, { n: d.pointNr }) : ''].filter(Boolean).join(' · ');
  return `<article class="too-decyzja${d.irreversible ? ' app-krytyczna' : ''}" data-decyzja="${esc(d.id)}">
    <div class="too-decyzja__glowa"><div style="flex:1"><div class="too-nadtytul" style="color:${d.irreversible ? 'var(--too-blad)' : 'var(--too-decyzja-tekst)'}">${esc(d.irreversible ? T.krytyczna : T.decyzja)}</div>
      <div class="too-decyzja__tytul">${esc(d.title)}</div></div>
      ${oczekuje ? plakietka('decyzja', T.oczekuje, true) : d.state === 'withdrawn' ? plakietka('', T.wycofana, true) : plakietka('ok', T.rozstrzygnieta, true)}</div>
    <p class="too-decyzja__opis">${esc(d.summary)}</p>
    <div class="app-meta">${esc(meta)}${meta ? ' · ' : ''}${esc(dataKrotka(d.firstSeenAt))}</div>
    ${d.irreversible ? `<div class="app-odcisk">${ikona('klodka')}${esc(T.nieodwracalnaOpis)}</div>` : ''}
    ${oczekuje ? `<div class="too-decyzja__akcje"><button class="too-btn too-btn--decyzja too-btn--maly" type="button" data-pokaz="${esc(d.id)}">${ikona('decyzja', true)}${esc(T.jakRozstrzygnac)}</button></div>` : ''}
    ${pokazano ? `<div class="too-komunikat" role="status" style="margin-top:12px">${ikona('info')}<div style="flex:1;min-width:0"><div class="too-komunikat__tytul">${esc(T.wSesjiTytul)}</div>
      <div class="too-komunikat__opis">${esc(pokazano.place ? t(T.wSesjiOpis, { miejsce: pokazano.place }) : T.wSesjiOpisBezMiejsca)}</div>
      <code class="too-mono app-polecenie" id="polecenie-${esc(d.id)}">${esc(pokazano.instruction)}</code>
      <button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-kopiuj="polecenie-${esc(d.id)}" style="margin-top:8px">${ikona('kopiuj', true)}${esc(T.kopiuj)}</button></div></div>` : ''}
  </article>`;
}

function kartaZlecenia(z: OrderInfo): string {
  const stan = STANY_ZLECEN[z.state] ?? { tekst: z.state, rodzaj: '' as RodzajPlakietki };
  const pracuje = z.state === 'running';
  return `<article class="app-agent${pracuje ? ' app-agent--pracuje' : ''}"><div class="app-agent__glowa">
      <span class="too-ikona-tlo ${pracuje ? 'too-ikona-tlo--too' : z.state === 'awaiting_decision' ? 'too-ikona-tlo--decyzja' : ''}">${ikona('agent')}</span>
      <div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(z.title || z.id)}</div><div class="too-lista__opis">${esc(z.role || '–')}</div></div>
      ${plakietka(stan.rodzaj, stan.tekst)}</div>
    ${typeof z.costUsd === 'number' ? `<span class="too-num app-meta">${esc(t(T.koszt, { kwota: usd(z.costUsd) }))}</span>` : ''}</article>`;
}

export function montujDecyzje(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.tytul)}</h2><div class="too-ekran-glowa__koniec">
      <button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" aria-label="${esc(T.odswiezAria)}" title="${esc(T.odswiezAria)}">${esc(TEKST.ogolne.odswiez)}</button></div></div>
    <div class="app-tresc">
      <div class="too-zakladki" role="tablist" aria-label="${esc(T.zakladkiAria)}">
        <button role="tab" id="tab-oczekujace" aria-selected="true" aria-pressed="true" data-tab="oczekujace">${esc(T.oczekujace)}</button>
        <button role="tab" id="tab-rozstrzygniete" aria-selected="false" aria-pressed="false" data-tab="rozstrzygniete" tabindex="-1">${esc(T.rozstrzygniete)}</button>
        <button role="tab" id="tab-agenci" aria-selected="false" aria-pressed="false" data-tab="agenci" tabindex="-1">${esc(T.agenci)}</button></div>
      <div id="panel" role="tabpanel" aria-live="polite" aria-busy="true" class="app-stos"></div></div>`;
  const panel = korzen.querySelector<HTMLElement>('#panel')!;
  let zakladka: Zakladka = 'oczekujace';
  let decyzje: DecisionInfo[] = [];
  let zlecenia: OrderInfo[] = [];
  const pokazane = new Map<string, DecisionShown>();
  let aktywny = true;
  let pierwszeLadowanie = true;
  const generacja = licznikGeneracji();

  function rysuj(): void {
    if (!aktywny) return;
    if (zakladka === 'agenci') {
      panel.innerHTML = zlecenia.length === 0
        ? stanPusty('agent', T.pustyAgenci.tytul, T.pustyAgenci.opis)
        : zlecenia.map(kartaZlecenia).join('');
      return;
    }
    const lista = decyzje.filter((d) => (zakladka === 'oczekujace' ? d.state === 'pending' : d.state !== 'pending'));
    const pusty = zakladka === 'oczekujace' ? T.pustyOczekujace : T.pustyRozstrzygniete;
    panel.innerHTML = lista.length === 0
      ? stanPusty('decyzja', pusty.tytul, pusty.opis)
      : lista.map((d) => kartaDecyzji(d, pokazane.get(d.id))).join('');
  }

  async function wczytaj(odswiez = false): Promise<void> {
    const g = generacja.nastepna();
    panel.setAttribute('aria-busy', 'true');
    // Szkielet tylko przy pierwszym ładowaniu — odświeżenie wywołane zdarzeniem (decisions.pending/agents.state) nie zastępuje
    // widocznej listy pustym szkieletem, tylko podmienia ją po cichu, gdy dojdą nowe dane.
    if (pierwszeLadowanie) panel.innerHTML = stanSzkieletu();
    try {
      const [d, z] = await Promise.all([odswiez ? aplikacja.klient.odswiezDecyzje() : aplikacja.klient.decyzje(), aplikacja.klient.zlecenia()]);
      if (!aktywny || !generacja.aktualna(g)) return; // starsza odpowiedź nie nadpisuje nowszej
      decyzje = d.items;
      zlecenia = z.items;
      pierwszeLadowanie = false;
      rysuj();
      pojawienieListy(panel);
    } catch (blad) {
      if (!aktywny || !generacja.aktualna(g)) return;
      panel.innerHTML = komunikatZBledu(blad, T.blad, 'odswiez');
    } finally {
      if (generacja.aktualna(g)) panel.setAttribute('aria-busy', 'false');
    }
  }

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const tab = cel.closest<HTMLElement>('[data-tab]');
    if (tab) {
      zakladka = tab.dataset['tab'] as Zakladka;
      for (const t of korzen.querySelectorAll<HTMLElement>('[role=tab]')) {
        const wybrana = t === tab;
        t.setAttribute('aria-selected', String(wybrana));
        t.setAttribute('aria-pressed', String(wybrana));
        t.tabIndex = wybrana ? 0 : -1;
      }
      rysuj();
      return;
    }
    const pokaz = cel.closest<HTMLElement>('[data-pokaz]');
    if (pokaz) {
      const id = pokaz.dataset['pokaz']!;
      void aplikacja.klient.pokazWSesji(id).then((w) => { pokazane.set(id, w); rysuj(); })
        .catch((e) => aplikacja.toast(tytulZBledu(e, T.poleceniaBlad), 'blad'));
      return;
    }
    const kopiuj = cel.closest<HTMLElement>('[data-kopiuj]');
    if (kopiuj) {
      const tekst = document.getElementById(kopiuj.dataset['kopiuj']!)?.textContent ?? '';
      void navigator.clipboard?.writeText(tekst).then(() => aplikacja.toast(T.skopiowano), () => aplikacja.toast(T.kopiowanieBlad, 'blad'));
      return;
    }
    if (cel.closest('[data-akcja=odswiez]')) void wczytaj(true);
  });
  korzen.addEventListener('keydown', (z) => {
    const t = z.target as HTMLElement;
    if (t.getAttribute('role') !== 'tab' || (z.key !== 'ArrowRight' && z.key !== 'ArrowLeft')) return;
    const taby = [...korzen.querySelectorAll<HTMLElement>('[role=tab]')];
    const nastepny = taby[(taby.indexOf(t) + (z.key === 'ArrowRight' ? 1 : -1) + taby.length) % taby.length]!;
    nastepny.focus();
    nastepny.click();
  });

  const wypisz = aplikacja.nasluchuj((k) => {
    if (k.type === 'decisions.pending' || k.type === 'agents.state') void wczytaj();
  });
  void wczytaj();
  return () => { aktywny = false; wypisz(); };
}
