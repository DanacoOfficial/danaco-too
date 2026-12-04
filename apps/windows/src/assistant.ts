// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Pomocnik przy kursorze: dymek przy zaznaczonym tekście. Zaznaczenie jest wyłącznie danymi — nie poleceniem.
// Rozmowa głosowa (przycisk mikrofonu, skrót Ctrl+Alt+M, „Mów” w przyborniku): wypowiedź rozpoznaje rdzeń, odpowiedź jest
// czytana na głos; zaznaczony tekst (jeśli jest) trafia do polecenia jako dane.
import './styles.css';
import type { ChatChunk, ChatEnd, Envelope } from '@danaco-too/contract';
import { tooBlad } from './components/too-elements';
import { pustaRozmowa, zastosujFragment, zastosujKoniec, zHistorii, type StanRozmowy } from './lib/chat';
import { el } from './lib/dom';
import { wywolaj } from './lib/bridge';
import { api, pobierzStan, uruchomSesje } from './lib/session';
import { budujPolecenie, czekajNa, DZIALANIA, LIMIT_POLACZENIA_MS, type Dzialanie } from './lib/assistant';
import { GlosPomocnika, polecenieGlosowe, type Komunikat, type StanGlosu } from './lib/voice';
import { opisStanu } from '../../extension/src/lib/voice-logic.ts';
import { TEKST } from '../../web/src/text/pl.ts';
import { wczytajMotyw } from '../../web/src/ui/theme.ts';

// motyw okna głównego (wspólny localStorage — okna pomocnicze na tym samym schemacie https)
const zastosujMotyw = (): void => document.documentElement.setAttribute('data-theme', wczytajMotyw());
zastosujMotyw();
window.addEventListener('storage', zastosujMotyw);
import type { SesjaWs, StanPolaczenia } from './lib/ws';

const korzen = document.getElementById('too-aplikacja')!;
let zaznaczenie = '';
let rozmowa: StanRozmowy = pustaRozmowa('');
let sesja: SesjaWs | null = null;
let gotowe = false;
let stanPolaczenia: StanPolaczenia = 'niesparowane';
const G = TEKST.funkcjeUrzadzen.glos;
const glos = new GlosPomocnika({ stan: rysujGlos, blad: pokazBlad, wypowiedz: wyslijWypowiedz });

const zamknij = () => void wywolaj('zamknij_okno_pomocnicze', { etykieta: 'pomocnik' });

function wynikTekst(): string {
  return rozmowa.wiadomosci.filter((w) => w.rola === 'assistant').map((w) => w.tekst).join('\n');
}

function odswiezWynik(): void {
  const miejsce = document.getElementById('too-pomocnik-wynik');
  if (!miejsce) return;
  const t = wynikTekst();
  miejsce.textContent = t || (rozmowa.id ? '…' : '');
  const kopiuj = document.getElementById('too-pomocnik-kopiuj') as HTMLButtonElement | null;
  if (kopiuj) kopiuj.disabled = !(gotowe && t);
}

function naZdarzenie(k: Envelope): void {
  if (k.type === 'chat.chunk') {
    rozmowa = zastosujFragment(rozmowa, k.payload as unknown as ChatChunk);
  } else if (k.type === 'chat.end') {
    const koniec = k.payload as unknown as ChatEnd;
    if (koniec.conversationId !== rozmowa.id) return;
    rozmowa = zastosujKoniec(rozmowa, koniec);
    gotowe = true;
    void glos.naOdpowiedz(wynikTekst(), koniec.reason === 'complete');
  } else if (k.type === 'error') {
    glos.naBlad((k.payload as { code?: string }).code);
    return;
  } else return;
  odswiezWynik();
}

function pokazBlad(k: Komunikat | string): void {
  const blad = document.getElementById('too-pomocnik-blad');
  if (!blad) return;
  blad.replaceChildren(typeof k === 'string' ? tooBlad(k) : tooBlad(`${k.tytul} ${k.opis}`));
}

const IKONA: Record<StanGlosu, string> = { bezczynny: 'mikrofon', sluchanie: 'stop', rozpoznawanie: 'stop', oczekiwanie: 'stop', odczyt: 'glosnik' };

function ikona(nazwa: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'too-ik');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/too-icons.svg#i-${nazwa}`);
  svg.append(use);
  return svg;
}

function rysujGlos(st: StanGlosu): void {
  const przycisk = document.getElementById('too-pomocnik-mikrofon');
  const opis = document.getElementById('too-pomocnik-glos-stan');
  if (!przycisk || !opis) return;
  const etykieta = st === 'bezczynny' ? G.przycisk : st === 'sluchanie' ? G.zakoncz : st === 'odczyt' ? G.przerwij : TEKST.ogolne.anuluj;
  przycisk.dataset['stan'] = st;
  przycisk.setAttribute('aria-pressed', String(st !== 'bezczynny'));
  przycisk.setAttribute('aria-label', etykieta);
  przycisk.title = st === 'bezczynny' ? `${G.przycisk} (Ctrl+Alt+M)` : etykieta;
  przycisk.replaceChildren(ikona(IKONA[st]), el('span', {}, st === 'bezczynny' ? G.przycisk : etykieta));
  opis.textContent = opisStanu(st);
  opis.dataset['stan'] = st;
  if (st === 'sluchanie') document.getElementById('too-pomocnik-blad')?.replaceChildren();
}

/**
 * Sesja WS musi być połączona przed wysłaniem polecenia (inaczej fragmenty odpowiedzi przepadają); najwyżej 5 s,
 * potem polecenie i tak idzie, a odpowiedź dociąga historia rozmowy.
 */
async function zapewnijSesje(coreUrl: string): Promise<void> {
  sesja ??= uruchomSesje(coreUrl, naZdarzenie, (s) => { stanPolaczenia = s; });
  await czekajNa(() => stanPolaczenia === 'polaczono', LIMIT_POLACZENIA_MS, { przerwij: () => stanPolaczenia === 'odwolane' });
}

/** Rozpoznana wypowiedź → nowa rozmowa pomocnika (zaznaczenie jako dane), odpowiedź strumieniem i odczyt. */
async function wyslijWypowiedz(tekst: string): Promise<boolean> {
  const wypowiedz = document.getElementById('too-pomocnik-wypowiedz');
  if (wypowiedz) { wypowiedz.textContent = `„${tekst}”`; wypowiedz.hidden = false; }
  try {
    const stan = await pobierzStan();
    if (!stan.sparowane) throw new Error('Urządzenie nie jest sparowane — otwórz okno główne.');
    await zapewnijSesje(stan.coreUrl);
    const r = await api.zalozRozmowe(`Pomocnik: ${G.przycisk.toLowerCase()}`);
    rozmowa = pustaRozmowa(r.conversationId);
    gotowe = false;
    odswiezWynik();
    await api.wyslij(r.conversationId, polecenieGlosowe(tekst, zaznaczenie), crypto.randomUUID());
    void dociagnijZHistorii(r.conversationId);
    return true;
  } catch (e) {
    pokazBlad(e instanceof Error ? e.message : String(e));
    return false;
  }
}

const przerwa = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

// Zapas, gdy gniazdo WS nie dostarcza strumienia (np. proxy bez /ws): odpowiedź z historii rozmowy co 1,5 s, najwyżej 90 s.
// Po chat.end (albo po upływie limitu) zawsze pobiera pełny tekst z historii i podmienia nim wynik — strumień mógł zgubić fragment.
async function dociagnijZHistorii(id: string): Promise<void> {
  for (let proba = 0; proba < 60; proba++) {
    await przerwa(1500);
    if (rozmowa.id !== id) return;
    const koniecStrumienia = gotowe; // chat.end już był: odczyt wywołał strumień, historia tylko uzupełnia tekst
    try {
      const h = await api.historia(id);
      if (rozmowa.id !== id || !h.items.some((m) => m.role === 'assistant' && m.text)) continue;
      rozmowa = zHistorii(id, h.items);
      gotowe = true;
      odswiezWynik();
      if (!koniecStrumienia) void glos.naOdpowiedz(wynikTekst(), true);
      return;
    } catch {
      /* chwilowy błąd sieci — kolejna próba */
    }
  }
}

async function uruchom(d: Dzialanie): Promise<void> {
  const blad = document.getElementById('too-pomocnik-blad')!;
  blad.replaceChildren();
  const polecenie = budujPolecenie(d, zaznaczenie);
  if (!polecenie) return void blad.replaceChildren(tooBlad('Zaznacz tekst w dowolnej aplikacji i wywołaj pomocnika ponownie.'));
  try {
    const stan = await pobierzStan();
    if (!stan.sparowane) throw new Error('Urządzenie nie jest sparowane — otwórz okno główne.');
    await zapewnijSesje(stan.coreUrl);
    const r = await api.zalozRozmowe(`Pomocnik: ${DZIALANIA[d].etykieta}`);
    rozmowa = pustaRozmowa(r.conversationId);
    gotowe = false;
    odswiezWynik();
    await api.wyslij(r.conversationId, polecenie, crypto.randomUUID());
    void dociagnijZHistorii(r.conversationId);
  } catch (e) {
    blad.replaceChildren(tooBlad(e instanceof Error ? e.message : String(e)));
  }
}

function rysuj(): void {
  const przyciski = (Object.keys(DZIALANIA) as Dzialanie[]).map((d) => {
    const b = el('button', { class: 'too-przycisk too-przycisk--maly', type: 'button', 'data-testid': `pomocnik-${d}` }, DZIALANIA[d].etykieta);
    b.addEventListener('click', () => void uruchom(d));
    return b;
  });
  const kopiuj = el('button', { class: 'too-przycisk too-przycisk--maly', id: 'too-pomocnik-kopiuj', type: 'button', disabled: true }, 'Kopiuj');
  kopiuj.addEventListener('click', () => void navigator.clipboard.writeText(wynikTekst()));
  const zam = el('button', { class: 'too-tytul__przycisk', type: 'button', 'aria-label': 'Zamknij pomocnika' }, '×');
  zam.addEventListener('click', () => { glos.anuluj(); zamknij(); });
  const mikrofon = el('button', { class: 'too-przycisk too-przycisk--maly too-mikrofon', id: 'too-pomocnik-mikrofon', type: 'button', 'data-testid': 'pomocnik-glos', 'data-stan': 'bezczynny', 'aria-pressed': 'false' });
  mikrofon.addEventListener('click', () => glos.przelacz());
  korzen.replaceChildren(
    el(
      'div',
      { class: 'too-pomocnik', 'data-testid': 'pomocnik', 'data-tauri-drag-region': '' },
      el('div', { class: 'too-pomocnik__gora', 'data-tauri-drag-region': '' }, el('strong', {}, 'Danaco Too'), zam),
      el('blockquote', { class: 'too-pomocnik__cytat', 'data-testid': 'pomocnik-zaznaczenie' }, zaznaczenie ? zaznaczenie.slice(0, 400) : 'Brak zaznaczonego tekstu.'),
      el('div', { class: 'too-pomocnik__akcje' }, mikrofon, ...przyciski),
      el('div', { class: 'too-pomocnik__glos', id: 'too-pomocnik-glos-stan', role: 'status', 'aria-live': 'polite' }),
      el('div', { class: 'too-pomocnik__wypowiedz', id: 'too-pomocnik-wypowiedz', hidden: true }),
      el('div', { class: 'too-pomocnik__wynik', id: 'too-pomocnik-wynik', 'aria-live': 'polite' }),
      el('div', { id: 'too-pomocnik-blad' }),
      el('div', { class: 'too-pomocnik__akcje' }, kopiuj),
    ),
  );
  rysujGlos(glos.stan);
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { glos.anuluj(); zamknij(); } });
// Utrata ognia zamyka pomocnika — chyba że trwa rozmowa głosowa (nagranie, rozpoznanie, odczyt).
window.addEventListener('blur', () => setTimeout(() => !document.hasFocus() && glos.stan === 'bezczynny' && zamknij(), 150));

/** Start rozmowy głosowej zlecony przez Rust (skrót, przybornik) — flaga odbierana raz, także gdy okno dopiero powstało. */
async function odbierzStartGlosu(): Promise<void> {
  if (await wywolaj<boolean>('pomocnik_odbierz_glos')) void glos.start();
}

void wywolaj<string>('zaznaczenie_biezace').then((t) => {
  zaznaczenie = t;
  rysuj();
  void odbierzStartGlosu();
});
void import('@tauri-apps/api/event').then((m) => {
  void m.listen<string>('pomocnik:zaznaczenie', (e) => {
    glos.anuluj();
    zaznaczenie = e.payload;
    rozmowa = pustaRozmowa('');
    rysuj();
  });
  void m.listen('pomocnik:glos', () => void odbierzStartGlosu());
});
rysuj();
