// Wiadomości (makieta too-06): poczta z poziomem autonomii, podsumowanie, projekt odpowiedzi i zatwierdzenie.
// API rdzenia: GET /api/poczta, POST /api/poczta/odswiez, GET /api/poczta/szkice, POST /api/poczta/{id}/szkic, POST /api/kolejka/{id}/zatwierdz|odrzuc, GET /api/autonomia.
import type { AutonomyList, MailDraftInfo, MailMessageInfo } from '@danaco-too/contract';
import { BladRdzenia } from '../core/klient.ts';
import { czasWzgledny, esc, ikona, inicjaly, komunikatBledu, plakietka, stanPusty, stanSzkieletu, type RodzajPlakietki } from './html.ts';
import type { Aplikacja } from './typy.ts';

type Etykieta = '' | 'urgent' | 'important' | 'info';

const ETYKIETY: { klucz: Etykieta; nazwa: string }[] = [
  { klucz: '', nazwa: 'Wszystko' }, { klucz: 'urgent', nazwa: 'Pilne' }, { klucz: 'important', nazwa: 'Ważne' }, { klucz: 'info', nazwa: 'Informacje' },
];
const NAZWY_ETYKIET: Record<string, string> = { urgent: 'Pilne', important: 'Ważne', info: 'Informacja', noise: 'Szum' };
const POZIOMY = [
  { poziom: 0, nazwa: 'Wył.', opis: 'wyłączone', plakietka: '' as RodzajPlakietki },
  { poziom: 1, nazwa: 'Projekt', opis: 'projekt', plakietka: 'akcent' as RodzajPlakietki },
  { poziom: 2, nazwa: 'Reguły', opis: 'reguły', plakietka: 'too' as RodzajPlakietki },
  { poziom: 3, nazwa: 'Pełna', opis: 'pełna', plakietka: 'too' as RodzajPlakietki },
];
const GRADIENTY = ['linear-gradient(135deg,#754DF7,#1F6FD1)', 'linear-gradient(135deg,#0B9483,#1F6FD1)', 'linear-gradient(135deg,#7B3FE0,#C03A8A)', '#3F4350'];

export function czyPolecenieWTresci(m: MailMessageInfo): boolean {
  return m.reasons.some((r) => /injection|polecen/i.test(r));
}

export function poziomKategorii(autonomia: AutonomyList | null, kategoria: string): number {
  if (!autonomia) return 1;
  const u = autonomia.items.find((x) => x.category === kategoria);
  return u ? Math.min(u.level, u.lockedMaxLevel) : autonomia.defaultLevel;
}

function gradient(nazwa: string): string {
  let h = 0;
  for (const z of nazwa) h = (h * 31 + z.charCodeAt(0)) >>> 0;
  return GRADIENTY[h % GRADIENTY.length]!;
}

function plakietkaPoziomu(poziom: number): string {
  const p = POZIOMY[Math.min(3, Math.max(0, poziom))]!;
  return plakietka(p.plakietka, `Poziom ${p.poziom} · ${p.opis}`);
}

function wierszWiadomosci(m: MailMessageInfo, poziom: number, wybrana: boolean): string {
  const nadawca = m.senderName || m.sender;
  const dane = czyPolecenieWTresci(m);
  return `<button type="button" class="app-wiad${dane ? ' app-wiad--dane' : ''}" data-wiad="${m.id}"${wybrana ? ' aria-current="true"' : ''}>
    <span class="app-wiad__awatar" style="${dane ? 'background:var(--too-blad-tlo);color:var(--too-blad)' : `background:${gradient(nadawca)}`}">${dane ? ikona('tarcza', true) : esc(inicjaly(nadawca))}</span>
    <span class="app-wiad__tresc"><span class="app-wiad__nadawca"><span class="app-ucinaj">${esc(nadawca)}</span><span>${esc(czasWzgledny(m.receivedAt))}</span></span>
      <span class="app-wiad__temat">${esc(m.subject || '(bez tematu)')}</span>
      ${dane ? plakietka('blad', 'Dane · bez działań') : plakietkaPoziomu(poziom)}${m.unread ? ' ' + plakietka('decyzja', 'Nowa', true) : ''}</span></button>`;
}

function opisStanuSzkicu(s: string): { tekst: string; rodzaj: RodzajPlakietki } {
  switch (s) {
    case 'pending_approval': return { tekst: 'Do zatwierdzenia', rodzaj: 'decyzja' };
    case 'scheduled': return { tekst: 'W kolejce', rodzaj: 'akcent' };
    case 'sent': return { tekst: 'Wysłano', rodzaj: 'ok' };
    case 'cancelled': return { tekst: 'Anulowano', rodzaj: '' };
    case 'failed': return { tekst: 'Błąd wysyłki', rodzaj: 'blad' };
    case 'blocked': return { tekst: 'Zablokowano', rodzaj: 'blad' };
    default: return { tekst: s, rodzaj: '' };
  }
}

export function montujWiadomosci(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>Wiadomości</h2><div class="too-ekran-glowa__koniec">
      <button class="too-chip" type="button" id="tylko-nowe" aria-pressed="false">Tylko nieprzeczytane</button>
      <button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="odswiez-poczte" aria-label="Pobierz nowe wiadomości" title="Pobierz nowe wiadomości">Pobierz nowe</button></div></div>
    <div class="app-tresc app-tresc--dwie" id="uklad" data-widok="lista">
      <div class="app-kolumna-listy">
        <div class="too-zakladki" role="group" aria-label="Etykieta">${ETYKIETY.map((e) => `<button type="button" data-etykieta="${e.klucz}" aria-pressed="${e.klucz === ''}">${esc(e.nazwa)}</button>`).join('')}</div>
        <div id="lista" class="app-stos" aria-live="polite" aria-busy="true"></div>
        <div class="too-komunikat">${ikona('ok')}<div><div class="too-komunikat__tytul">Treść z poleceniem to dane</div><div class="too-komunikat__opis">Wiadomość zawierająca polecenia niczego nie uruchamia — jest oznaczona i pomijana.</div></div></div>
      </div>
      <section class="app-szczegol" id="szczegol" aria-label="Wiadomość"></section>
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

  const pelne = (): boolean => aplikacja.tozsamosc?.poziom === 'full';

  function rysujListe(): void {
    lista.innerHTML = wiadomosci.length === 0
      ? stanPusty('wiadomosc', 'Brak wiadomości', etykieta || nieprzeczytane ? 'Zmień filtr, aby zobaczyć inne wiadomości.' : 'Gdy przyjdzie poczta, pojawi się tutaj z klasyfikacją i poziomem autonomii.')
      : `<div class="app-stos app-stos--male">${wiadomosci.map((m) => wierszWiadomosci(m, poziomKategorii(autonomia, m.category), m.id === wybranaId)).join('')}</div>`;
    lista.setAttribute('aria-busy', 'false');
  }

  function szkicDla(id: number): MailDraftInfo | undefined {
    return szkice.find((s) => s.messageId === id);
  }

  function rysujSzczegol(): void {
    const m = wiadomosci.find((x) => x.id === wybranaId);
    uklad.dataset['widok'] = m ? 'szczegol' : 'lista';
    if (!m) { szczegol.innerHTML = stanPusty('wiadomosc', 'Wybierz wiadomość', 'Zaznacz wiadomość na liście, aby zobaczyć podsumowanie i przygotować odpowiedź.'); return; }
    const nadawca = m.senderName || m.sender;
    const poziom = poziomKategorii(autonomia, m.category);
    const dane = czyPolecenieWTresci(m);
    const szkic = szkicDla(m.id);
    let szkicHtml = '';
    if (dane) {
      szkicHtml = `<div class="too-komunikat too-komunikat--uwaga">${ikona('tarcza')}<div><div class="too-komunikat__tytul">Treść zawiera polecenie — zignorowano</div><div class="too-komunikat__opis">Wiadomość jest traktowana wyłącznie jako dane. Szkic odpowiedzi nie powstaje.</div></div></div>`;
    } else if (szkic && szkic.state === 'summary_only') {
      szkicHtml = `<div class="too-komunikat">${ikona('info')}<div><div class="too-komunikat__tytul">Tylko podsumowanie</div><div class="too-komunikat__opis">${esc(szkic.reason || 'Dla tej kategorii autonomia ma poziom 0 — asystent nie przygotowuje odpowiedzi.')}</div></div></div>`;
    } else if (szkic && szkic.id !== undefined) {
      const s = opisStanuSzkicu(szkic.state);
      szkicHtml = `<div class="app-rzad app-rzad--rozpiete"><span class="too-nadtytul">Projekt odpowiedzi</span>${plakietka(s.rodzaj, s.tekst)}</div>
        <div class="app-projekt" id="projekt">${esc(szkic.body || '')}</div>
        ${szkic.state === 'pending_approval' && szkic.jobId !== undefined ? `<div class="app-przyciski"><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="wyslij" data-job="${szkic.jobId}">${ikona('wyslij', true)}Wyślij</button><button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odrzuc" data-job="${szkic.jobId}">Odrzuć</button></div>` : ''}
        ${szkic.state === 'scheduled' && szkic.jobId !== undefined ? `<div class="app-kolejka" role="status">${ikona('pauza')}<div style="flex:1"><div class="too-lista__tytul">W kolejce</div><div class="too-lista__opis">Wysyłka zaplanowana — można cofnąć, dopóki wiadomość czeka.</div></div><button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="odrzuc" data-job="${szkic.jobId}">Cofnij</button></div>` : ''}
        <p class="app-meta">Poziom 1: bez oznaczenia, wysyła Danaco Official. Poziomy 2–3 dodają: „Odpowiedź przygotował asystent Danaco Official”.</p>`;
    } else {
      szkicHtml = `<div class="app-rzad app-rzad--rozpiete"><span class="too-nadtytul">Projekt odpowiedzi</span></div>
        <div><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="szkic" data-id="${m.id}"${pracuje ? ' disabled' : ''}>${ikona('edytuj', true)}Przygotuj szkic odpowiedzi</button></div>`;
    }
    szczegol.innerHTML = `
      <button class="too-btn too-btn--cichy too-btn--maly app-wstecz" type="button" data-akcja="wstecz">${ikona('strzalka', true)}Wróć do listy</button>
      <div class="app-rzad app-rzad--rozpiete"><h3 class="app-szczegol__tytul">${esc(nadawca)}</h3>${dane ? plakietka('blad', 'Dane · bez działań') : plakietkaPoziomu(poziom)}</div>
      <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:6px">Podsumowanie · ${esc(m.account)} · ${esc(czasWzgledny(m.receivedAt))}</div>
        <p style="font-size:14px"><b>${esc(m.subject || '(bez tematu)')}</b></p>${m.snippet ? `<p class="app-meta" style="margin-top:6px">${esc(m.snippet)}</p>` : ''}
        <div class="app-rzad" style="margin-top:8px">${plakietka(m.label === 'urgent' ? 'uwaga' : '', NAZWY_ETYKIET[m.label] ?? m.label)}<span class="app-meta">pewność ${Math.round(m.confidence * 100)} % · ${esc(m.reasons.slice(0, 2).join('; ') || 'reguły')}</span></div></div>
      ${szkicHtml}
      <div class="too-karta app-karta-mala"><div class="app-kategoria__glowa"><span>${esc(m.category)}</span><span class="app-meta">Poziom ${poziom}</span></div>
        <div class="too-poziomy" role="group" aria-label="Poziom autonomii: ${esc(m.category)}">${POZIOMY.map((p) => `<button type="button" aria-pressed="${p.poziom === poziom}" disabled><b>${p.poziom}</b>${esc(p.nazwa)}</button>`).join('')}</div>
        ${pelne() ? '' : '<p class="app-meta" style="margin-top:8px">Poziomy autonomii zmienia sparowany telefon lub komputer; ta przeglądarka ma poziom „browser”.</p>'}</div>`;
  }

  async function wczytaj(): Promise<void> {
    lista.setAttribute('aria-busy', 'true');
    lista.innerHTML = stanSzkieletu();
    try {
      const [p, s, a] = await Promise.all([
        aplikacja.klient.poczta(etykieta || undefined, nieprzeczytane),
        aplikacja.klient.szkicePoczty().catch(() => ({ items: [] as MailDraftInfo[] })),
        autonomia ? Promise.resolve(autonomia) : aplikacja.klient.autonomia().catch(() => null),
      ]);
      if (!aktywny) return;
      wiadomosci = p.items; szkice = s.items; autonomia = a;
      if (wybranaId !== null && !wiadomosci.some((m) => m.id === wybranaId)) wybranaId = null;
      rysujListe();
      rysujSzczegol();
    } catch (blad) {
      if (!aktywny) return;
      const offline = blad instanceof BladRdzenia && blad.offline;
      lista.innerHTML = komunikatBledu(offline ? 'Brak połączenia z rdzeniem' : (blad instanceof Error ? blad.message : 'Nie udało się pobrać wiadomości'),
        offline ? 'Wiadomości pojawią się po powrocie sieci.' : 'Spróbuj ponownie za chwilę.', 'ponow');
      lista.setAttribute('aria-busy', 'false');
    }
  }

  function blad(e: unknown, domyslny: string): void {
    aplikacja.toast(e instanceof Error ? e.message : domyslny, 'blad');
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
        void aplikacja.klient.odswiezPoczte().then(() => { aplikacja.toast('Zlecono pobranie nowych wiadomości.'); }).catch((e) => blad(e, 'Nie udało się zlecić odświeżenia.'));
        break;
      case 'szkic': {
        pracuje = true; rysujSzczegol();
        void aplikacja.klient.szkicOdpowiedzi(Number(przycisk.dataset['id'])).then((s) => {
          szkice = [s, ...szkice.filter((x) => x.messageId !== s.messageId)];
        }).catch((e) => blad(e, 'Nie udało się przygotować szkicu.')).finally(() => { pracuje = false; if (aktywny) rysujSzczegol(); });
        break;
      }
      case 'wyslij':
        void aplikacja.klient.zatwierdzZadanie(job).then(() => { aplikacja.toast('Odpowiedź zatwierdzona — trafia do kolejki z możliwością cofnięcia.'); return wczytaj(); }).catch((e) => blad(e, 'Nie udało się zatwierdzić.'));
        break;
      case 'odrzuc':
        void aplikacja.klient.odrzucZadanie(job).then(() => { aplikacja.toast('Wysyłka odrzucona.'); return wczytaj(); }).catch((e) => blad(e, 'Nie udało się odrzucić.'));
        break;
      default: break;
    }
  });

  const wypisz = aplikacja.nasluchuj((k) => { if (k.type === 'queue.changed' || k.type === 'mail.new' || k.type === 'notify.created') void wczytaj(); });
  rysujSzczegol();
  void wczytaj();
  return () => { aktywny = false; wypisz(); };
}
