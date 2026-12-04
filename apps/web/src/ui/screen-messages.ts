// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Wiadomości (makieta too-06): poczta z poziomem autonomii, podsumowanie, projekt odpowiedzi i zatwierdzenie.
// API rdzenia: GET /api/poczta, POST /api/poczta/odswiez, GET /api/poczta/szkice, POST /api/poczta/{id}/szkic, POST /api/kolejka/{id}/zatwierdz|odrzuc, GET /api/autonomia.
import type { AutonomyList, MailDraftInfo, MailMessageInfo } from '@danaco-too/contract';
import { BladRdzenia } from '../core/client.ts';
import { t, TEKST } from '../text/pl.ts';
import { czasWzgledny, esc, ikona, inicjaly, plakietka, stanPusty, stanSzkieletu, type RodzajPlakietki } from './html.ts';
import { blokSzczegolow, komunikatZBledu, tytulZBledu } from './text-html.ts';
import { pojawienieListy } from './motion.ts';
import type { Aplikacja } from './types.ts';

type Etykieta = '' | 'urgent' | 'important' | 'info';

const T = TEKST.wiadomosci;
const ETYKIETY: { klucz: Etykieta; nazwa: string }[] = [
  { klucz: '', nazwa: T.etykiety[''] }, { klucz: 'urgent', nazwa: T.etykiety.urgent }, { klucz: 'important', nazwa: T.etykiety.important }, { klucz: 'info', nazwa: T.etykiety.info },
];
const NAZWY_ETYKIET: Record<string, string> = T.nazwyEtykiet;
const RODZAJE_PLAKIETEK: RodzajPlakietki[] = ['', 'akcent', 'too', 'too'];
const POZIOMY = [0, 1, 2, 3].map((poziom) => ({ poziom, nazwa: T.poziomy[poziom]!, opis: T.poziomyOpis[poziom]!, plakietka: RODZAJE_PLAKIETEK[poziom]! }));
const GRADIENTY = ['linear-gradient(135deg,#754DF7,#1F6FD1)', 'linear-gradient(135deg,#0B9483,#1F6FD1)', 'linear-gradient(135deg,#7B3FE0,#C03A8A)', '#3F4350'];

export function czyPolecenieWTresci(m: MailMessageInfo): boolean {
  return m.reasons.some((r) => /injection|polecen/i.test(r));
}

export function poziomKategorii(autonomia: AutonomyList | null, kategoria: string): number {
  if (!autonomia) return 1;
  const u = autonomia.items.find((x) => x.category === kategoria);
  return u ? Math.min(u.level, u.lockedMaxLevel) : autonomia.defaultLevel;
}

/** Licznik generacji żądań: odpowiedź starsza niż ostatnio rozpoczęte żądanie jest odrzucana po `await`. */
export function licznikGeneracji(): { nastepna(): number; aktualna(g: number): boolean } {
  let g = 0;
  return { nastepna: () => ++g, aktualna: (n) => n === g };
}

export type WynikZadania = { wynik: 'ok' } | { wynik: 'konflikt' } | { wynik: 'blad'; blad: unknown } | { wynik: 'pominieto' };

/**
 * Zatwierdzenie lub odrzucenie zadania z kolejki: do końca żądania zadanie jest w `wToku` (przyciski dostają disabled
 * i aria-busy przy każdym rysowaniu), drugie kliknięcie jest pomijane. E_CONFLICT (ktoś już rozstrzygnął) to nie błąd
 * dla użytkownika — wynik „konflikt” oznacza odświeżenie listy bez komunikatu o błędzie.
 */
export async function wykonajZadanieKolejki(wToku: Set<number>, job: number, zadanie: () => Promise<unknown>, odswiez: () => void): Promise<WynikZadania> {
  if (wToku.has(job)) return { wynik: 'pominieto' };
  wToku.add(job);
  odswiez();
  try {
    await zadanie();
    return { wynik: 'ok' };
  } catch (blad) {
    return blad instanceof BladRdzenia && blad.kod === 'E_CONFLICT' ? { wynik: 'konflikt' } : { wynik: 'blad', blad };
  } finally {
    wToku.delete(job);
    odswiez();
  }
}

function gradient(nazwa: string): string {
  let h = 0;
  for (const z of nazwa) h = (h * 31 + z.charCodeAt(0)) >>> 0;
  return GRADIENTY[h % GRADIENTY.length]!;
}

function plakietkaPoziomu(poziom: number): string {
  const p = POZIOMY[Math.min(3, Math.max(0, poziom))]!;
  return plakietka(p.plakietka, t(T.plakietkaPoziomu, { n: p.poziom, opis: p.opis }));
}

function wierszWiadomosci(m: MailMessageInfo, poziom: number, wybrana: boolean): string {
  const nadawca = m.senderName || m.sender;
  const dane = czyPolecenieWTresci(m);
  return `<button type="button" class="app-wiad${dane ? ' app-wiad--dane' : ''}" data-wiad="${m.id}"${wybrana ? ' aria-current="true"' : ''}>
    <span class="app-wiad__awatar" style="${dane ? 'background:var(--too-blad-tlo);color:var(--too-blad)' : `background:${gradient(nadawca)}`}">${dane ? ikona('tarcza', true) : esc(inicjaly(nadawca))}</span>
    <span class="app-wiad__tresc"><span class="app-wiad__nadawca"><span class="app-ucinaj">${esc(nadawca)}</span><span>${esc(czasWzgledny(m.receivedAt))}</span></span>
      <span class="app-wiad__temat">${esc(m.subject || T.bezTematu)}</span>
      ${dane ? plakietka('blad', T.zablokowana) : plakietkaPoziomu(poziom)}${m.unread ? ' ' + plakietka('decyzja', T.nowa, true) : ''}</span></button>`;
}

function atrybutyZajetosci(zajety: boolean): string {
  return zajety ? ' disabled aria-busy="true"' : '';
}

function opisStanuSzkicu(s: string): { tekst: string; rodzaj: RodzajPlakietki } {
  const S = T.stanySzkicu;
  switch (s) {
    case 'pending_approval': return { tekst: S.pending_approval, rodzaj: 'decyzja' };
    case 'scheduled': return { tekst: S.scheduled, rodzaj: 'akcent' };
    case 'sent': return { tekst: S.sent, rodzaj: 'ok' };
    case 'cancelled': return { tekst: S.cancelled, rodzaj: '' };
    case 'failed': return { tekst: S.failed, rodzaj: 'blad' };
    case 'blocked': return { tekst: S.blocked, rodzaj: 'blad' };
    default: return { tekst: s, rodzaj: '' };
  }
}

export function montujWiadomosci(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>${esc(T.tytul)}</h2><div class="too-ekran-glowa__koniec">
      <button class="too-chip" type="button" id="tylko-nowe" aria-pressed="false">${esc(T.tylkoNowe)}</button>
      <button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="odswiez-poczte" aria-label="${esc(T.pobierzAria)}" title="${esc(T.pobierzAria)}">${esc(T.pobierz)}</button></div></div>
    <div class="app-tresc app-tresc--dwie" id="uklad" data-widok="lista">
      <div class="app-kolumna-listy">
        <div class="too-zakladki" role="group" aria-label="${esc(T.filtrAria)}">${ETYKIETY.map((e) => `<button type="button" data-etykieta="${e.klucz}" aria-pressed="${e.klucz === ''}">${esc(e.nazwa)}</button>`).join('')}</div>
        <div id="lista" class="app-stos" aria-live="polite" aria-busy="true"></div>
        <div class="too-komunikat">${ikona('ok')}<div><div class="too-komunikat__tytul">${esc(T.ochronaTytul)}</div><div class="too-komunikat__opis">${esc(T.ochronaOpis)}</div></div></div>
      </div>
      <section class="app-szczegol" id="szczegol" aria-label="${esc(T.tytul)}"></section>
    </div>`;
  const uklad = korzen.querySelector<HTMLElement>('#uklad')!;
  const lista = korzen.querySelector<HTMLElement>('#lista')!;
  const szczegol = korzen.querySelector<HTMLElement>('#szczegol')!;
  const tylkoNowe = korzen.querySelector<HTMLElement>('#tylko-nowe')!;

  let aktywny = true;
  let wiadomosci: MailMessageInfo[] = [];
  let szkice: MailDraftInfo[] = [];
  let autonomia: AutonomyList | null = null;
  let etykieta: Etykieta = '';
  let nieprzeczytane = false;
  let wybranaId: number | null = null;
  let pracuje = false;
  const wToku = new Set<number>(); // zadania kolejki z trwającym zatwierdzeniem lub odrzuceniem
  const generacja = licznikGeneracji();

  const pelne = (): boolean => aplikacja.tozsamosc?.poziom === 'full';

  function rysujListe(): void {
    lista.innerHTML = wiadomosci.length === 0
      ? stanPusty('wiadomosc', T.pusty.tytul, etykieta || nieprzeczytane ? T.pustyFiltr.opis : T.pusty.opis)
      : `<div class="app-stos app-stos--male">${wiadomosci.map((m) => wierszWiadomosci(m, poziomKategorii(autonomia, m.category), m.id === wybranaId)).join('')}</div>`;
    lista.setAttribute('aria-busy', 'false');
  }

  function szkicDla(id: number): MailDraftInfo | undefined {
    return szkice.find((s) => s.messageId === id);
  }

  function rysujSzczegol(): void {
    const m = wiadomosci.find((x) => x.id === wybranaId);
    uklad.dataset['widok'] = m ? 'szczegol' : 'lista';
    if (!m) { szczegol.innerHTML = stanPusty('wiadomosc', T.wybierz.tytul, T.wybierz.opis); return; }
    const nadawca = m.senderName || m.sender;
    const poziom = poziomKategorii(autonomia, m.category);
    const dane = czyPolecenieWTresci(m);
    const szkic = szkicDla(m.id);
    let szkicHtml = '';
    if (dane) {
      szkicHtml = `<div class="too-komunikat too-komunikat--uwaga">${ikona('tarcza')}<div><div class="too-komunikat__tytul">${esc(T.zignorowano.tytul)}</div><div class="too-komunikat__opis">${esc(T.zignorowano.opis)}</div></div></div>`;
    } else if (szkic && szkic.state === 'summary_only') {
      szkicHtml = `<div class="too-komunikat">${ikona('info')}<div><div class="too-komunikat__tytul">${esc(T.tylkoPodsumowanie.tytul)}</div><div class="too-komunikat__opis">${esc(T.tylkoPodsumowanie.opis)}</div></div></div>`;
    } else if (szkic && szkic.id !== undefined) {
      const s = opisStanuSzkicu(szkic.state);
      szkicHtml = `<div class="app-rzad app-rzad--rozpiete"><span class="too-nadtytul">${esc(T.szkicNaglowek)}</span>${plakietka(s.rodzaj, s.tekst)}</div>
        <div class="app-projekt" id="projekt">${esc(szkic.body || '')}</div>
        ${szkic.state === 'pending_approval' && szkic.jobId !== undefined ? `<div class="app-przyciski"><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="wyslij" data-job="${szkic.jobId}"${atrybutyZajetosci(wToku.has(szkic.jobId))}>${ikona('wyslij', true)}${esc(T.wyslij)}</button><button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odrzuc" data-job="${szkic.jobId}"${atrybutyZajetosci(wToku.has(szkic.jobId))}>${esc(T.odrzuc)}</button></div>` : ''}
        ${szkic.state === 'scheduled' && szkic.jobId !== undefined ? `<div class="app-kolejka" role="status">${ikona('pauza')}<div style="flex:1"><div class="too-lista__tytul">${esc(T.wKolejce)}</div><div class="too-lista__opis">${esc(T.wKolejceOpis)}</div></div><button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="odrzuc" data-job="${szkic.jobId}"${atrybutyZajetosci(wToku.has(szkic.jobId))}>${esc(TEKST.ogolne.cofnij)}</button></div>` : ''}
        <p class="app-meta">${esc(T.podpisInfo)}</p>`;
    } else {
      szkicHtml = `<div class="app-rzad app-rzad--rozpiete"><span class="too-nadtytul">${esc(T.szkicNaglowek)}</span></div>
        <div><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="szkic" data-id="${m.id}"${pracuje ? ' disabled' : ''}>${ikona('edytuj', true)}${esc(T.przygotujSzkic)}</button></div>`;
    }
    szczegol.innerHTML = `
      <button class="too-btn too-btn--cichy too-btn--maly app-wstecz" type="button" data-akcja="wstecz">${ikona('strzalka', true)}${esc(TEKST.ogolne.wstecz)}</button>
      <div class="app-rzad app-rzad--rozpiete"><h3 class="app-szczegol__tytul">${esc(nadawca)}</h3>${dane ? plakietka('blad', T.zablokowana) : plakietkaPoziomu(poziom)}</div>
      <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:6px">${esc(t(T.podsumowanie, { konto: m.account, czas: czasWzgledny(m.receivedAt) }))}</div>
        <p style="font-size:14px"><b>${esc(m.subject || T.bezTematu)}</b></p>${m.snippet ? `<p class="app-meta" style="margin-top:6px">${esc(m.snippet)}</p>` : ''}
        <div class="app-rzad" style="margin-top:8px">${plakietka(m.label === 'urgent' ? 'uwaga' : '', NAZWY_ETYKIET[m.label] ?? m.label)}<span class="app-meta">${esc(t(T.pewnosc, { n: Math.round(m.confidence * 100) }))}</span></div>${m.reasons.length ? blokSzczegolow(t(T.powodySzczegoly, { powody: m.reasons.join('; ') })) : ''}</div>
      ${szkicHtml}
      <div class="too-karta app-karta-mala"><div class="app-kategoria__glowa"><span>${esc(m.category)}</span><span class="app-meta">${esc(t(T.poziomKategorii, { n: poziom }))}</span></div>
        <div class="too-poziomy" role="group" aria-label="${esc(t(T.poziomAria, { kategoria: m.category }))}">${POZIOMY.map((p) => `<button type="button" aria-pressed="${p.poziom === poziom}" disabled><b>${p.poziom}</b>${esc(p.nazwa)}</button>`).join('')}</div>
        ${pelne() ? '' : `<p class="app-meta" style="margin-top:8px">${esc(T.poziomTylkoOdczyt)}</p>`}</div>`;
  }

  async function wczytaj(): Promise<void> {
    const g = generacja.nastepna();
    lista.setAttribute('aria-busy', 'true');
    lista.innerHTML = stanSzkieletu();
    try {
      const [p, s, a] = await Promise.all([
        aplikacja.klient.poczta(etykieta || undefined, nieprzeczytane),
        aplikacja.klient.szkicePoczty().catch(() => ({ items: [] as MailDraftInfo[] })),
        autonomia ? Promise.resolve(autonomia) : aplikacja.klient.autonomia().catch(() => null),
      ]);
      if (!aktywny || !generacja.aktualna(g)) return; // starsza odpowiedź (np. po zmianie filtra) nie nadpisuje nowszej
      wiadomosci = p.items; szkice = s.items; autonomia = a;
      if (wybranaId !== null && !wiadomosci.some((m) => m.id === wybranaId)) wybranaId = null;
      rysujListe();
      pojawienieListy(lista.querySelector('.app-stos'));
      rysujSzczegol();
    } catch (blad) {
      if (!aktywny || !generacja.aktualna(g)) return;
      lista.innerHTML = komunikatZBledu(blad, T.blad, 'ponow');
      lista.setAttribute('aria-busy', 'false');
    }
  }

  function blad(e: unknown, domyslny: string): void {
    aplikacja.toast(tytulZBledu(e, domyslny), 'blad');
  }

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const et = cel.closest<HTMLElement>('[data-etykieta]');
    if (et) {
      etykieta = et.dataset['etykieta'] as Etykieta;
      for (const b of korzen.querySelectorAll<HTMLElement>('[data-etykieta]')) b.setAttribute('aria-pressed', String(b === et));
      void wczytaj();
      return;
    }
    if (cel.closest('#tylko-nowe')) {
      nieprzeczytane = !nieprzeczytane;
      tylkoNowe.setAttribute('aria-pressed', String(nieprzeczytane));
      void wczytaj();
      return;
    }
    const wiad = cel.closest<HTMLElement>('[data-wiad]');
    if (wiad) { wybranaId = Number(wiad.dataset['wiad']); rysujListe(); rysujSzczegol(); return; }
    const przycisk = cel.closest<HTMLElement>('[data-akcja]');
    const akcja = przycisk?.dataset['akcja'];
    if (!przycisk || !akcja) return;
    const job = Number(przycisk.dataset['job']);
    switch (akcja) {
      case 'wstecz': wybranaId = null; rysujListe(); rysujSzczegol(); break;
      case 'ponow': void wczytaj(); break;
      case 'odswiez-poczte':
        void aplikacja.klient.odswiezPoczte().then(() => { aplikacja.toast(T.pobieranie); }).catch((e) => blad(e, T.pobieranieBlad));
        break;
      case 'szkic': {
        pracuje = true; rysujSzczegol();
        void aplikacja.klient.szkicOdpowiedzi(Number(przycisk.dataset['id'])).then((s) => {
          szkice = [s, ...szkice.filter((x) => x.messageId !== s.messageId)];
        }).catch((e) => blad(e, T.szkicBlad)).finally(() => { pracuje = false; if (aktywny) rysujSzczegol(); });
        break;
      }
      case 'wyslij':
      case 'odrzuc': {
        const zatwierdz = akcja === 'wyslij';
        void wykonajZadanieKolejki(wToku, job, () => (zatwierdz ? aplikacja.klient.zatwierdzZadanie(job) : aplikacja.klient.odrzucZadanie(job)), () => { if (aktywny) rysujSzczegol(); }).then((w) => {
          if (!aktywny || w.wynik === 'pominieto') return;
          if (w.wynik === 'ok') aplikacja.toast(zatwierdz ? T.zatwierdzono : T.odrzucono);
          else if (w.wynik === 'blad') { blad(w.blad, zatwierdz ? T.zatwierdzBlad : T.odrzucBlad); return; }
          return wczytaj(); // także po E_CONFLICT: ktoś już rozstrzygnął — lista się odświeża, bez komunikatu o błędzie
        });
        break;
      }
      default: break;
    }
  });

  // „mail.new” nie istnieje w kontrakcie — poczta odświeża się na zmianę kolejki (zatwierdzenia szkiców) i powiadomienia.
  const wypisz = aplikacja.nasluchuj((k) => { if (k.type === 'queue.changed' || k.type === 'notify.created') void wczytaj(); });
  rysujSzczegol();
  void wczytaj();
  return () => { aktywny = false; wypisz(); };
}
