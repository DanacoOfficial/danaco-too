// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Kontekst (makieta too-05): zdanie podsumowania w ramce Zorzy, kafle ze stanem tekstem, „Najbliżej”, agenci. API: GET /api/context, /api/cost, /api/work-orders, /api/status.
import type { ContextSnapshot, OrderInfo, UsageSummary } from '@danaco-too/contract';
import { opisBledu } from '../text/errors.ts';
import { t, TEKST } from '../text/pl.ts';
import { esc, godzina, ikona, komunikatBledu, plakietka, stanSzkieletu, usd } from './html.ts';
import type { Aplikacja } from './types.ts';

interface Termin { uid?: string; start: string; end?: string; summary: string; allDay?: boolean }
interface Nieprzeczytane { mail: number; phone: number; urgentMail: { id: number; account?: string; from?: string }[] }

const T = TEKST.kontekst;

export function terminy(kontekst: ContextSnapshot): Termin[] {
  const kal = (kontekst.calendar ?? {}) as { now?: Termin[]; next24h?: Termin[] };
  return [...(kal.now ?? []), ...(kal.next24h ?? [])];
}

export function nieprzeczytane(kontekst: ContextSnapshot): Nieprzeczytane {
  const n = (kontekst.unread ?? {}) as Partial<Nieprzeczytane>;
  return { mail: Number(n.mail ?? 0), phone: Number(n.phone ?? 0), urgentMail: Array.isArray(n.urgentMail) ? n.urgentMail : [] };
}

/** Jedno zdanie podsumowania stanu (bez danych z treści wiadomości). */
export function zdanieKontekstu(kontekst: ContextSnapshot, aktywniAgenci: number, wersja: string): string {
  const n = nieprzeczytane(kontekst);
  const czesci: string[] = [wersja ? t(T.serwerDzialaWersja, { wersja }) : T.serwerDziala];
  czesci.push(aktywniAgenci === 0 ? T.agentow0 : aktywniAgenci === 1 ? T.agentow1 : t(T.agentowN, { n: aktywniAgenci }));
  if (kontekst.openDecisions > 0) czesci.push(t(T.decyzjeDoPodjecia, { n: kontekst.openDecisions }));
  if (kontekst.pendingApprovals > 0) czesci.push(t(T.zadaniaDoZatwierdzenia, { n: kontekst.pendingApprovals }));
  if (n.urgentMail.length > 0) czesci.push(t(T.pilneWiadomosci, { n: n.urgentMail.length }));
  return czesci.join(' ');
}

function kafel(plak: string, wartosc: string, opis: string, dodatek = ''): string {
  return `<div class="too-kafel">${plak}<span class="too-kafel__wartosc">${esc(wartosc)}</span><span class="too-kafel__opis">${esc(opis)}</span>${dodatek}</div>`;
}

function terminHtml(termin: Termin): string {
  const start = new Date(termin.start);
  const teraz = Date.now();
  const roznica = Math.round((start.getTime() - teraz) / 60_000);
  const kiedy = roznica <= 0 ? T.trwa : roznica < 60 ? t(T.zaMinut, { n: roznica }) : roznica < 1440 ? t(T.zaGodzin, { n: Math.round(roznica / 60) }) : T.jutro;
  return `<div class="app-termin">${ikona('kalendarz', true)}<b class="too-num">${esc(termin.allDay ? T.calyDzien : godzina(termin.start))}</b> ${esc(termin.summary)}<span>${esc(kiedy)}</span></div>`;
}

export function montujKontekst(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.tytul)}</h2><div class="too-ekran-glowa__koniec"><span id="plak-zywo"></span></div></div>
    <div class="app-tresc" id="zawartosc" aria-live="polite" aria-busy="true">${stanSzkieletu()}</div>`;
  const zawartosc = korzen.querySelector<HTMLElement>('#zawartosc')!;
  const plakZywo = korzen.querySelector<HTMLElement>('#plak-zywo')!;
  let aktywny = true;
  let kontekst: ContextSnapshot | null = null;
  let koszt: UsageSummary | null = null;
  let zlecenia: OrderInfo[] = [];
  let blad: string | null = null;

  function rysujZywo(): void {
    plakZywo.innerHTML = aplikacja.polaczenie === 'ok' ? plakietka('too', T.naZywo) : plakietka('blad', T.rozlaczono);
  }

  function rysuj(): void {
    if (!aktywny) return;
    rysujZywo();
    const ostrzezenie = blad
      ? `<div class="too-komunikat too-komunikat--blad" role="alert">${ikona('chmura-wyl')}<div><div class="too-komunikat__tytul">${esc(blad)}</div><div class="too-komunikat__opis">${esc(kontekst ? T.ostatniStan : T.blad.opis)}</div><button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="odswiez" style="margin-top:10px">${esc(TEKST.ogolne.sprobujPonownie)}</button></div></div>`
      : '';
    if (!kontekst) { zawartosc.innerHTML = ostrzezenie || stanSzkieletu(); zawartosc.setAttribute('aria-busy', String(!blad)); return; }
    const m = aplikacja.migawka;
    const n = nieprzeczytane(kontekst);
    const pracujace = zlecenia.filter((z) => z.state === 'running');
    const agenci = m?.activeAgents ?? pracujace.length;
    const nadchodzace = terminy(kontekst);
    zawartosc.innerHTML = `${ostrzezenie}
      <div class="app-kontekst">
        <div class="app-stos">
          <div class="app-zdanie"><h3>${ikona('gwiazdka', true)}${esc(T.naglowek)}</h3><p>${esc(zdanieKontekstu(kontekst, agenci, aplikacja.wersjaRdzenia))}</p>
            <div class="app-zdanie__stopka">${esc(t(T.stopka, { godzina: godzina(kontekst.generatedAt) }))}<button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" style="margin-left:auto">${esc(TEKST.ogolne.odswiez)}</button></div></div>
          <div class="too-kafle app-kafle too-sekwencja">
            ${kafel(kontekst.openDecisions > 0 ? plakietka('decyzja', T.plakietkaDoPodjecia) : plakietka('ok', T.plakietkaBrak), String(kontekst.openDecisions), T.kafelDecyzje)}
            ${kafel(kontekst.pendingApprovals > 0 ? plakietka('uwaga', T.plakietkaCzeka) : plakietka('ok', T.plakietkaBrak), String(kontekst.pendingApprovals), T.kafelZatwierdzenia)}
            ${kafel(agenci > 0 ? plakietka('too', T.plakietkaPracuja) : plakietka('', T.plakietkaBezZadan), String(agenci), T.kafelAgenci)}
            ${kafel(n.urgentMail.length > 0 ? plakietka('uwaga', t(T.plakietkaPilne, { n: n.urgentMail.length })) : plakietka('', T.plakietkaPoczta), String(n.mail), T.kafelPoczta)}
            ${kafel(plakietka('', T.plakietkaTelefon), String(n.phone), T.kafelTelefon)}
            ${kafel(plakietka('akcent', T.plakietkaDoba), koszt ? usd(koszt.costUsd) : TEKST.ogolne.brakDanych, t(T.kafelKoszt, { n: koszt?.calls ?? 0 }))}
          </div>
          <div class="too-nadtytul">${esc(T.najblizej)}</div>
          ${nadchodzace.length === 0 ? `<div class="app-meta">${esc(T.brakWydarzen)}</div>` : nadchodzace.map(terminHtml).join('')}
        </div>
        <div class="app-stos">
          <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:8px">${esc(T.agenci)}</div>
            ${pracujace.length === 0 ? `<div class="too-lista__opis">${esc(T.agentow0)}</div>` : `<div class="too-lista">${pracujace.map((z) => `<div class="too-lista__poz"><span class="too-ikona-tlo too-ikona-tlo--too" style="width:30px;height:30px">${ikona('agent', true)}</span><div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(z.title || z.id)}</div><div class="too-lista__opis">${esc(z.role || '')}</div></div>${typeof z.costUsd === 'number' ? `<b class="too-num" style="font-size:13px">${esc(usd(z.costUsd))}</b>` : ''}</div>`).join('')}</div>`}</div>
          <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:8px">${esc(T.pilne)}</div>
            ${n.urgentMail.length === 0 ? `<div class="too-lista__opis">${esc(T.brakPilnych)}</div>` : `<div class="too-lista">${n.urgentMail.map((u) => `<div class="too-lista__poz">${ikona('wiadomosc', true)}<span class="too-lista__tytul app-ucinaj">${esc(u.from ?? T.nieznanyNadawca)}</span><div class="too-lista__koniec">${plakietka('uwaga', T.pilna)}</div></div>`).join('')}</div>`}</div>
        </div>
      </div>`;
    zawartosc.setAttribute('aria-busy', 'false');
  }

  async function wczytaj(): Promise<void> {
    try {
      const [k, c, z] = await Promise.all([
        aplikacja.klient.kontekst(),
        aplikacja.klient.koszt(1).catch(() => null),
        aplikacja.klient.zlecenia().catch(() => ({ items: [] as OrderInfo[] })),
      ]);
      kontekst = k; koszt = c; zlecenia = z.items; blad = null;
    } catch (e) {
      blad = opisBledu(e, T.blad).tytul;
    }
    rysuj();
  }

  korzen.addEventListener('click', (z) => { if ((z.target as HTMLElement).closest('[data-akcja=odswiez]')) void wczytaj(); });
  const wypiszKoperty = aplikacja.nasluchuj((k) => { if (['decisions.pending', 'queue.changed', 'notify.created', 'agents.state'].includes(k.type)) void wczytaj(); });
  const wypiszZmiany = aplikacja.naZmianie(() => { rysujZywo(); });
  const zegar = window.setInterval(() => void wczytaj(), 30_000);
  void wczytaj();
  return () => { aktywny = false; wypiszKoperty(); wypiszZmiany(); clearInterval(zegar); };
}
