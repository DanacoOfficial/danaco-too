// Powłoka aplikacji: stan, kanał zdarzeń (WebSocket główny, SSE zapas), nawigacja i układ okna (wg makiet too-02, too-05, too-07).
import type { ChatChunk, ChatEnd, ConversationInfo, Envelope, SystemSnapshot } from '@danaco-too/contract';
import { BladRdzenia, KlientRdzenia } from '../core/klient.ts';
import { MagazynIndexedDb, type Magazyn, type Tozsamosc } from '../core/magazyn.ts';
import { generujPare, kluczPublicznyBase64, obslugujeEd25519 } from '../core/podpis.ts';
import { losowyId } from '../core/kodowanie.ts';
import {
  czasKrotki, dodajWiadomoscUzytkownika, opoznieniePonowienMs, oznaczWyslana, pustaRozmowa, zHistorii, zakonczOdpowiedz,
  zastosujFragment, type StanRozmowy,
} from '../core/rozmowa.ts';
import { adresWs, BladKanaluWs, uruchomKanalWs, type FabrykaGniazda } from '../core/ws.ts';
import { esc, ikona, plakietka } from './html.ts';
import { przelaczMotyw } from './motyw.ts';
import { wejscieEkranu, wejsciePowiadomienia, wyjsciePowiadomienia } from './ruch.ts';
import type { Aplikacja, MontujEkran, NazwaEkranu, Odmontuj, StanPolaczenia, Transport } from './typy.ts';
import { BladObslugi, montujParowanie } from './ekran-parowanie.ts';
import { t, TEKST } from '../tekst/pl.ts';
import { tytulZBledu } from './tekst-html.ts';
import { montujRozmowe, montujPanelTeraz } from './ekran-rozmowa.ts';
import { montujHistorie } from './ekran-historia.ts';
import { montujDecyzje } from './ekran-decyzje.ts';
import { montujUstawienia } from './ekran-ustawienia.ts';
import { montujDziennik } from './ekran-dziennik.ts';
import { montujAplikacje } from './ekran-aplikacje.ts';
import { montujPamiec } from './ekran-pamiec.ts';
import { montujKontekst } from './ekran-kontekst.ts';
import { montujWiadomosci } from './ekran-wiadomosci.ts';
import { montujWiecej } from './ekran-wiecej.ts';

interface PozycjaNawigacji {
  ekran: NazwaEkranu;
  nazwa: string;
  ikona: string;
  montuj: MontujEkran;
  panel?: boolean;
}

/** Moduły w pasku bocznym (kolejność wg makiety too-02). */
const MODULY: PozycjaNawigacji[] = [
  { ekran: 'rozmowa', nazwa: TEKST.nawigacja.rozmowa, ikona: 'rozmowa', montuj: montujRozmowe, panel: true },
  { ekran: 'kontekst', nazwa: TEKST.nawigacja.kontekst, ikona: 'kontekst', montuj: montujKontekst },
  { ekran: 'decyzje', nazwa: TEKST.nawigacja.decyzje, ikona: 'decyzja', montuj: montujDecyzje },
  { ekran: 'wiadomosci', nazwa: TEKST.nawigacja.wiadomosci, ikona: 'wiadomosc', montuj: montujWiadomosci },
  { ekran: 'pamiec', nazwa: TEKST.nawigacja.pamiec, ikona: 'pamiec', montuj: montujPamiec },
  { ekran: 'dziennik', nazwa: TEKST.nawigacja.dziennik, ikona: 'dziennik', montuj: montujDziennik },
];
const POZOSTALE: PozycjaNawigacji[] = [
  { ekran: 'historia', nazwa: TEKST.nawigacja.historia, ikona: 'rozmowa', montuj: montujHistorie },
  { ekran: 'aplikacje', nazwa: TEKST.nawigacja.aplikacje, ikona: 'start', montuj: montujAplikacje },
  { ekran: 'ustawienia', nazwa: TEKST.nawigacja.ustawienia, ikona: 'ustawienia', montuj: montujUstawienia },
  { ekran: 'wiecej', nazwa: TEKST.nawigacja.wiecej, ikona: 'wiecej', montuj: montujWiecej },
];
const WSZYSTKIE = [...MODULY, ...POZOSTALE];

const KLUCZ_ROZMOWY = 'too-rozmowa';
const OKNO_BEZ_AKTYWNOSCI_MS = 35_000;
const PRZERWA_NA_WS_MS = 60_000;

function czekaj(ms: number, sygnal: AbortSignal): Promise<void> {
  return new Promise((rozwiaz) => {
    const t = setTimeout(rozwiaz, ms);
    sygnal.addEventListener('abort', () => { clearTimeout(t); rozwiaz(); }, { once: true });
  });
}

export function rozbijHash(hash: string): { ekran: NazwaEkranu; podsciezka: string } {
  const [nazwa, ...reszta] = hash.replace(/^#\/?/, '').split('?')[0]!.split('/');
  const znany = WSZYSTKIE.some((p) => p.ekran === nazwa);
  return { ekran: (znany ? nazwa : 'rozmowa') as NazwaEkranu, podsciezka: reszta.join('/') };
}

export class AplikacjaToo implements Aplikacja {
  readonly klient: KlientRdzenia;
  tozsamosc: Tozsamosc | null = null;
  polaczenie: StanPolaczenia = 'laczenie';
  transport: Transport = null;
  migawka: SystemSnapshot | null = null;
  rozmowa: StanRozmowy = pustaRozmowa;
  wersjaRdzenia = '';
  pierwszaDecyzja: { id: string; title: string } | null = null;
  ostatnieRozmowy: ConversationInfo[] = [];

  private korzen!: HTMLElement;
  private magazyn: Magazyn;
  private fabrykaWs: FabrykaGniazda | undefined;
  private sluchacze = new Set<(k: Envelope) => void>();
  private sluchaczeZmian = new Set<() => void>();
  private odmontujEkran: Odmontuj | null = null;
  private odmontujPanel: Odmontuj | null = null;
  private ekranBiezacy: string | null = null;
  private zatrzymany = false;
  private sterowanie: AbortController | null = null;
  private ostatniSeq: number | null = null;
  private aktywnosc = Date.now();
  private skrzynka: { id: string; tekst: string; rozmowaId: string }[] = [];
  private wysylkaSkrzynki = false;
  private zegary: number[] = [];
  private pobieranieStanu = false;
  private bylaPrzerwa = false;
  private wsOdCzasu = 0;

  constructor(klient: KlientRdzenia = new KlientRdzenia(''), magazyn: Magazyn = new MagazynIndexedDb(), fabrykaWs?: FabrykaGniazda) {
    this.klient = klient;
    this.magazyn = magazyn;
    this.fabrykaWs = fabrykaWs;
  }

  // --- uruchomienie ---
  async start(korzen: HTMLElement): Promise<void> {
    this.korzen = korzen;
    window.addEventListener('hashchange', () => this.pokazEkran());
    window.addEventListener('online', () => { if (this.tozsamosc) this.ponowPolaczenie(); });
    window.addEventListener('offline', () => this.ustawPolaczenie('offline'));
    let tozsamosc: Tozsamosc | null = null;
    try {
      tozsamosc = await this.magazyn.wczytaj();
    } catch {
      tozsamosc = null;
    }
    if (tozsamosc?.deviceId) await this.zalogujZ(tozsamosc);
    else this.pokazParowanie();
  }

  private async zalogujZ(tozsamosc: Tozsamosc): Promise<void> {
    this.tozsamosc = tozsamosc;
    this.zatrzymany = false;
    this.ostatniSeq = null;
    this.wsOdCzasu = 0;
    this.klient.ustawTozsamosc({ deviceId: tozsamosc.deviceId!, prywatny: tozsamosc.klucze.prywatny });
    this.zbudujPowloke();
    this.pokazEkran();
    void this.wczytajOstatniaRozmowe();
    void this.petlaStrumienia();
    void this.odswiezStan();
    this.zegary.push(window.setInterval(() => void this.odswiezStan(), 30_000));
    this.zegary.push(window.setInterval(() => {
      if (this.polaczenie === 'ok' && Date.now() - this.aktywnosc > OKNO_BEZ_AKTYWNOSCI_MS) this.sterowanie?.abort();
    }, 10_000));
    void this.klient.zdrowie().then((z) => { this.wersjaRdzenia = z.version; this.powiadomOZmianie(); }).catch(() => undefined);
  }

  // --- parowanie ---
  private pokazParowanie(komunikat?: string): void {
    this.zatrzymajPolaczenie();
    this.odmontujBiezacy();
    this.korzen.innerHTML = '';
    const okno = document.createElement('div');
    okno.className = 'app-okno';
    okno.innerHTML = `
      <header class="too-okno__belka app-belka"><img src="/logo/too-sygnet.svg" width="22" height="22" alt="">${esc(TEKST.aplikacja.nazwa)}<div class="app-belka__koniec">${this.przelacznikMotywu()}</div></header>
      <main class="app-parowanie" id="ekran-korzen"></main>`;
    this.korzen.append(okno);
    okno.querySelector('[data-akcja=motyw]')!.addEventListener('click', () => przelaczMotyw());
    montujParowanie(this, okno.querySelector<HTMLElement>('#ekran-korzen')!, komunikat);
  }

  private przelacznikMotywu(): string {
    return `<button type="button" class="too-motyw" data-akcja="motyw" aria-label="${esc(TEKST.aplikacja.motywAria)}" title="${esc(TEKST.aplikacja.motywTytul)}"><span class="too-motyw__galka"><span class="too-motyw__slonce">${ikona('slonce')}</span><span class="too-motyw__ksiezyc">${ikona('ksiezyc')}</span></span></button>`;
  }

  /** Generuje klucz Ed25519 (niewyeksportowywalny), rejestruje urządzenie kodem jednorazowym i zapisuje tożsamość. */
  async sparuj(kod: string, nazwa: string): Promise<void> {
    if (!obslugujeEd25519()) throw new BladObslugi();
    let tozsamosc = await this.magazyn.wczytaj().catch(() => null);
    if (!tozsamosc) {
      const klucze = await generujPare();
      tozsamosc = { klucze, kluczPubliczny: await kluczPublicznyBase64(klucze.publiczny), utworzono: new Date().toISOString() };
      await this.magazyn.zapisz(tozsamosc);
    }
    const wynik = await this.klient.zarejestruj(kod.replace(/[\s-]/g, '').toUpperCase(), nazwa, tozsamosc.kluczPubliczny, tozsamosc.klucze.prywatny);
    tozsamosc = { ...tozsamosc, deviceId: wynik.deviceId, nazwa, poziom: wynik.level };
    await this.magazyn.zapisz(tozsamosc);
    await this.zalogujZ(tozsamosc);
  }

  async zapomnijUrzadzenie(): Promise<void> {
    await this.magazyn.usun().catch(() => undefined);
    this.tozsamosc = null;
    this.klient.ustawTozsamosc(null);
    this.rozmowa = pustaRozmowa;
    this.skrzynka = [];
    this.ostatnieRozmowy = [];
    try { localStorage.removeItem(KLUCZ_ROZMOWY); } catch { /* brak magazynu */ }
    this.pokazParowanie(TEKST.parowanie.odlaczono);
  }

  // --- powłoka ---
  private zbudujPowloke(): void {
    this.korzen.innerHTML = '';
    const okno = document.createElement('div');
    okno.className = 'app-okno';
    const pozycjaBoczna = (p: PozycjaNawigacji): string =>
      `<a class="too-boczny__poz" href="#/${p.ekran}" data-ekran="${p.ekran}">${ikona(p.ikona)}${esc(p.nazwa)}<span class="app-licznik" data-licznik="${p.ekran}" hidden></span></a>`;
    const pozycjaDolna = (p: PozycjaNawigacji): string =>
      `<a href="#/${p.ekran}" data-ekran="${p.ekran}">${ikona(p.ikona)}${esc(p.nazwa)}<span class="too-licznik" data-licznik="${p.ekran}" hidden></span></a>`;
    okno.innerHTML = `
      <header class="too-okno__belka app-belka"><img src="/logo/too-sygnet.svg" width="22" height="22" alt="">${esc(TEKST.aplikacja.nazwa)}
        <span id="belka-stan"></span>
        <div class="app-belka__koniec">${this.przelacznikMotywu()}</div></header>
      <div class="app-cialo">
        <nav class="too-boczny app-boczny" aria-label="${esc(TEKST.nawigacja.aria)}">
          ${MODULY.map(pozycjaBoczna).join('')}
          <div class="too-boczny__naglowek">${esc(TEKST.nawigacja.ostatnieRozmowy)}</div>
          <div id="ostatnie-rozmowy"></div>
          <div class="app-boczny__dol">
            <a class="too-boczny__poz" href="#/aplikacje" data-ekran="aplikacje">${ikona('start')}${esc(TEKST.nawigacja.aplikacje)}</a>
            <a class="too-boczny__poz" href="#/ustawienia" data-ekran="ustawienia">${ikona('ustawienia')}${esc(TEKST.nawigacja.ustawienia)}</a>
          </div>
        </nav>
        <main class="app-glowny" id="ekran-korzen"></main>
        <aside class="app-panel" id="panel-teraz" aria-label="${esc(TEKST.teraz.tytul)}" hidden></aside>
      </div>
      <nav class="too-nawigacja-dol app-dol" aria-label="${esc(TEKST.nawigacja.ariaDolna)}">
        ${[MODULY[0]!, MODULY[1]!, MODULY[2]!].map(pozycjaDolna).join('')}
        <a href="#/wiecej" data-ekran="wiecej">${ikona('wiecej')}${esc(TEKST.nawigacja.wiecej)}</a>
      </nav>
      <div class="app-toasty" id="toasty" aria-live="polite"></div>`;
    this.korzen.append(okno);
    okno.querySelector('[data-akcja=motyw]')!.addEventListener('click', () => przelaczMotyw());
    this.naZmianie(() => { this.rysujBelke(); this.rysujLicznikiIRozmowy(); });
    this.rysujBelke();
    this.rysujLicznikiIRozmowy();
  }

  private rysujBelke(): void {
    const el = this.korzen.querySelector('#belka-stan');
    if (!el) return;
    const nazwaTransportu = this.transport === 'ws' ? TEKST.polaczenie.ws : this.transport === 'sse' ? TEKST.polaczenie.sse : '';
    el.setAttribute('data-transport', this.transport ?? '');
    el.setAttribute('title', nazwaTransportu ? t(TEKST.polaczenie.tytul, { sposob: nazwaTransportu }) : TEKST.polaczenie.brak);
    el.innerHTML = this.polaczenie === 'ok'
      ? plakietka('ok', TEKST.polaczenie.polaczono)
      : this.polaczenie === 'laczenie' ? plakietka('akcent', TEKST.polaczenie.laczenie) : plakietka('blad', TEKST.polaczenie.rozlaczono);
  }

  private rysujLicznikiIRozmowy(): void {
    const decyzje = this.migawka?.pendingDecisions ?? 0;
    for (const el of this.korzen.querySelectorAll<HTMLElement>('[data-licznik=decyzje]')) {
      el.hidden = decyzje === 0;
      el.textContent = String(decyzje);
      el.className = el.classList.contains('too-licznik') ? 'too-licznik' : 'too-plakietka too-plakietka--decyzja too-plakietka--bez-kropki app-licznik';
    }
    const lista = this.korzen.querySelector<HTMLElement>('#ostatnie-rozmowy');
    if (lista) {
      lista.innerHTML = this.ostatnieRozmowy.length === 0
        ? `<span class="app-boczny__pusto">${esc(TEKST.nawigacja.brakRozmow)}</span>`
        : this.ostatnieRozmowy.slice(0, 5).map((r) =>
          `<a class="too-boczny__poz app-rozmowa-poz" href="#/rozmowa" data-rozmowa="${esc(r.conversationId)}"${this.rozmowa.rozmowaId === r.conversationId ? ' aria-current="true"' : ''}><span class="app-ucinaj">${esc(r.title || TEKST.nawigacja.rozmowaBezTytulu)}</span></a>`).join('')
        + `<a class="too-boczny__poz" href="#/historia" data-ekran="historia">${esc(TEKST.nawigacja.wszystkieRozmowy)}</a>`;
      for (const a of lista.querySelectorAll<HTMLElement>('[data-rozmowa]')) {
        a.addEventListener('click', (z) => { z.preventDefault(); void this.otworzRozmowe(a.dataset['rozmowa']!).then(() => this.idz('rozmowa')).catch(() => this.toast(TEKST.rozmowa.otwarcieBlad, 'blad')); });
      }
    }
  }

  private odmontujBiezacy(): void {
    this.odmontujEkran?.();
    this.odmontujEkran = null;
    this.odmontujPanel?.();
    this.odmontujPanel = null;
    this.ekranBiezacy = null;
  }

  private pokazEkran(): void {
    if (!this.tozsamosc) return;
    const { ekran, podsciezka } = rozbijHash(location.hash);
    const pozycja = WSZYSTKIE.find((p) => p.ekran === ekran) ?? MODULY[0]!;
    const stary = this.korzen.querySelector<HTMLElement>('#ekran-korzen');
    if (!stary) return;
    const klucz = `${pozycja.ekran}/${podsciezka}`;
    if (this.ekranBiezacy === klucz) return;
    this.odmontujBiezacy();
    this.ekranBiezacy = klucz;
    // Świeży element na każdy ekran: słuchacze zdarzeń poprzednich ekranów nie przechodzą na kolejne (brak podwójnych działań).
    const korzen = stary.cloneNode(false) as HTMLElement;
    stary.replaceWith(korzen);
    const aktywnaSekcja = pozycja.ekran === 'historia' ? 'rozmowa' : pozycja.ekran;
    for (const a of this.korzen.querySelectorAll<HTMLElement>('[data-ekran]')) {
      if (a.dataset['ekran'] === aktywnaSekcja || (pozycja.ekran === 'historia' && a.dataset['ekran'] === 'historia')) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    const panel = this.korzen.querySelector<HTMLElement>('#panel-teraz');
    if (panel) {
      panel.hidden = !pozycja.panel;
      panel.innerHTML = '';
      if (pozycja.panel) this.odmontujPanel = montujPanelTeraz(this, panel);
    }
    this.odmontujEkran = pozycja.montuj(this, korzen, podsciezka) ?? null;
    wejscieEkranu(korzen);
    document.title = t(TEKST.aplikacja.tytulOkna, { ekran: pozycja.nazwa });
  }

  idz(ekran: NazwaEkranu, podsciezka = ''): void {
    const cel = `#/${ekran}${podsciezka ? `/${podsciezka}` : ''}`;
    if (location.hash === cel) { this.ekranBiezacy = null; this.pokazEkran(); }
    else location.hash = cel;
  }

  toast(tekst: string, rodzaj: 'info' | 'blad' = 'info'): void {
    const kontener = this.korzen.querySelector('#toasty');
    if (!kontener) return;
    const el = document.createElement('div');
    el.className = `too-toast too-szklo app-toast${rodzaj === 'blad' ? ' app-toast--blad' : ''}`;
    el.setAttribute('role', rodzaj === 'blad' ? 'alert' : 'status');
    el.innerHTML = `<span class="too-ikona-tlo too-ikona-tlo--${rodzaj === 'blad' ? 'blad' : 'ok'}" style="width:30px;height:30px">${ikona(rodzaj === 'blad' ? 'uwaga' : 'ok', true)}</span><div class="too-lista__tytul"></div>`;
    el.querySelector('.too-lista__tytul')!.textContent = tekst;
    kontener.append(el);
    wejsciePowiadomienia(el);
    setTimeout(() => wyjsciePowiadomienia(el, () => el.remove()), 6000);
  }

  // --- zdarzenia ---
  nasluchuj(funkcja: (koperta: Envelope) => void): () => void {
    this.sluchacze.add(funkcja);
    return () => this.sluchacze.delete(funkcja);
  }

  naZmianie(funkcja: () => void): () => void {
    this.sluchaczeZmian.add(funkcja);
    return () => this.sluchaczeZmian.delete(funkcja);
  }

  private powiadomOZmianie(): void {
    for (const f of this.sluchaczeZmian) f();
  }

  private ustawPolaczenie(stan: StanPolaczenia): void {
    if (this.polaczenie === stan) return;
    if (stan === 'offline') { this.bylaPrzerwa = true; this.transport = null; }
    this.polaczenie = stan;
    this.powiadomOZmianie();
  }

  private ustawTransport(transport: Transport): void {
    if (this.transport === transport) return;
    this.transport = transport;
    this.powiadomOZmianie();
  }

  private zatrzymajPolaczenie(): void {
    this.zatrzymany = true;
    this.sterowanie?.abort();
    for (const z of this.zegary) clearInterval(z);
    this.zegary = [];
    this.sluchaczeZmian.clear();
    this.sluchacze.clear();
    this.transport = null;
  }

  private ponowPolaczenie(): void {
    this.sterowanie?.abort();
  }

  /** Jeden cykl połączenia: najpierw WebSocket, a gdy nie dojdzie do gotowości — zapas SSE. Zwraca po zamknięciu kanału. */
  private async cyklPolaczenia(sterowanie: AbortController, naGotowe: () => void): Promise<void> {
    const tozsamosc = this.tozsamosc!;
    if (typeof WebSocket !== 'undefined' && Date.now() >= this.wsOdCzasu) {
      try {
        await uruchomKanalWs(
          { adres: adresWs(location), deviceId: tozsamosc.deviceId!, prywatny: tozsamosc.klucze.prywatny, ostatnieId: this.ostatniSeq, fabryka: this.fabrykaWs, naAktywnosc: () => { this.aktywnosc = Date.now(); } },
          (k) => this.obsluz(k), sterowanie.signal, () => { this.ustawTransport('ws'); naGotowe(); },
        );
        return;
      } catch (blad) {
        if (!(blad instanceof BladKanaluWs) || !blad.przedGotowoscia) return;
        this.wsOdCzasu = Date.now() + PRZERWA_NA_WS_MS; // WebSocket niedostępny (np. proxy bez /ws) — zapas SSE
      }
    }
    if (sterowanie.signal.aborted) return;
    await this.klient.strumien(this.ostatniSeq, (k) => this.obsluz(k), sterowanie.signal,
      () => { this.ustawTransport('sse'); naGotowe(); }, () => { this.aktywnosc = Date.now(); });
  }

  private async petlaStrumienia(): Promise<void> {
    let proba = 0;
    while (this.tozsamosc && !this.zatrzymany) {
      const sterowanie = new AbortController();
      this.sterowanie = sterowanie;
      this.aktywnosc = Date.now();
      try {
        await this.cyklPolaczenia(sterowanie, () => { proba = 0; this.aktywnosc = Date.now(); });
      } catch (blad) {
        if (blad instanceof BladRdzenia && (blad.kod === 'E_DEVICE_REVOKED' || blad.status === 401)) {
          this.pokazParowanie(blad.kod === 'E_DEVICE_REVOKED' ? TEKST.parowanie.odwolano : TEKST.parowanie.nierozpoznano);
          void this.magazyn.usun().catch(() => undefined);
          this.tozsamosc = null;
          return;
        }
      }
      if (this.zatrzymany) return;
      this.ustawPolaczenie('offline');
      await czekaj(opoznieniePonowienMs(proba++), sterowanie.signal.aborted ? new AbortController().signal : sterowanie.signal);
    }
  }

  private obsluz(koperta: Envelope): void {
    this.aktywnosc = Date.now();
    if (typeof koperta.seq === 'number') this.ostatniSeq = Math.max(this.ostatniSeq ?? 0, koperta.seq);
    const ladunek = koperta.payload as Record<string, unknown>;
    switch (koperta.type) {
      case 'stream.ready':
        this.ustawPolaczenie('ok');
        if (this.bylaPrzerwa && ladunek['resumed'] !== true) void this.przeladujRozmowe();
        this.bylaPrzerwa = false;
        void this.wyslijSkrzynke();
        void this.odswiezStan();
        break;
      case 'chat.chunk': {
        const c = ladunek as unknown as ChatChunk;
        this.rozmowa = zastosujFragment(this.rozmowa, c.conversationId, c.index, c.text, czasKrotki(koperta.timestamp));
        break;
      }
      case 'chat.end': {
        const k = ladunek as unknown as ChatEnd;
        this.rozmowa = zakonczOdpowiedz(this.rozmowa, k.conversationId, k.reason, czasKrotki(koperta.timestamp));
        void this.odswiezRozmowy();
        break;
      }
      case 'error':
        if (ladunek['code'] === 'E_RESUME_GAP') { this.ostatniSeq = null; void this.przeladujRozmowe(); void this.odswiezStan(); }
        break;
      case 'notify.created':
        this.toast(String(ladunek['title'] ?? TEKST.ogolne.nowePowiadomienie));
        void this.odswiezStan();
        break;
      case 'decisions.pending':
      case 'agents.state':
      case 'queue.changed':
        void this.odswiezStan();
        break;
      default:
        break;
    }
    for (const f of this.sluchacze) f(koperta);
  }

  async odswiezStan(): Promise<void> {
    if (!this.tozsamosc || this.pobieranieStanu) return;
    this.pobieranieStanu = true;
    try {
      this.migawka = await this.klient.stan();
      if (this.migawka.pendingDecisions > 0) {
        const lista = await this.klient.decyzje('pending').catch(() => null);
        const pierwsza = lista?.items[0];
        this.pierwszaDecyzja = pierwsza ? { id: pierwsza.id, title: pierwsza.title } : null;
      } else {
        this.pierwszaDecyzja = null;
      }
      void this.odswiezRozmowy();
      if (this.polaczenie === 'offline') this.ponowPolaczenie();
      this.powiadomOZmianie();
    } catch (blad) {
      if (blad instanceof BladRdzenia && blad.offline) this.ustawPolaczenie('offline');
    } finally {
      this.pobieranieStanu = false;
    }
  }

  private async odswiezRozmowy(): Promise<void> {
    try {
      this.ostatnieRozmowy = (await this.klient.rozmowy(6)).items;
      this.rysujLicznikiIRozmowy();
    } catch { /* lista pomocnicza — błąd nie przeszkadza */ }
  }

  // --- rozmowa ---
  private zapamietajRozmowe(id: string | null): void {
    try {
      if (id) localStorage.setItem(KLUCZ_ROZMOWY, id);
      else localStorage.removeItem(KLUCZ_ROZMOWY);
    } catch { /* brak magazynu */ }
  }

  private async wczytajOstatniaRozmowe(): Promise<void> {
    let id: string | null = null;
    try { id = localStorage.getItem(KLUCZ_ROZMOWY); } catch { /* brak magazynu */ }
    if (!id) return;
    await this.otworzRozmowe(id).catch(() => undefined);
  }

  private async przeladujRozmowe(): Promise<void> {
    if (this.rozmowa.rozmowaId) await this.otworzRozmowe(this.rozmowa.rozmowaId).catch(() => undefined);
  }

  private powiadomUi(): void {
    for (const f of this.sluchacze) f({ type: 'ui.rozmowa', id: '', sessionId: '', payload: {}, status: 'ok', timestamp: new Date().toISOString() });
  }

  async otworzRozmowe(id: string): Promise<void> {
    const historia = await this.klient.historia(id);
    const niewyslane = this.rozmowa.rozmowaId === id ? this.rozmowa.dymki.filter((d) => d.rola === 'user' && (d.stan === 'blad' || d.stan === 'wysylanie')) : [];
    this.rozmowa = zHistorii(id, historia.items);
    this.rozmowa = { ...this.rozmowa, dymki: [...this.rozmowa.dymki, ...niewyslane] };
    this.zapamietajRozmowe(id);
    this.powiadomOZmianie();
    this.powiadomUi();
  }

  nowaRozmowa(): void {
    this.rozmowa = pustaRozmowa;
    this.zapamietajRozmowe(null);
    this.powiadomUi();
  }

  async wyslijWiadomosc(tekst: string): Promise<void> {
    const czysty = tekst.trim();
    if (!czysty) return;
    const id = losowyId();
    if (!this.rozmowa.rozmowaId) {
      try {
        const nowa = await this.klient.zalozRozmowe(czysty.slice(0, 60));
        this.rozmowa = { ...this.rozmowa, rozmowaId: nowa.conversationId };
        this.zapamietajRozmowe(nowa.conversationId);
      } catch (blad) {
        this.rozmowa = dodajWiadomoscUzytkownika(this.rozmowa, id, czysty, czasKrotki(new Date().toISOString()));
        this.rozmowa = oznaczWyslana(this.rozmowa, id, false);
        this.skrzynka.push({ id, tekst: czysty, rozmowaId: '' });
        this.powiadomUi();
        this.zglosBlad(blad);
        return;
      }
    }
    this.rozmowa = dodajWiadomoscUzytkownika(this.rozmowa, id, czysty, czasKrotki(new Date().toISOString()));
    this.powiadomUi();
    await this.wyslijJedna(id, czysty, this.rozmowa.rozmowaId!);
  }

  private async wyslijJedna(id: string, tekst: string, rozmowaId: string): Promise<boolean> {
    try {
      await this.klient.wyslij(rozmowaId, tekst, id);
      this.rozmowa = oznaczWyslana(this.rozmowa, id, true);
      this.skrzynka = this.skrzynka.filter((w) => w.id !== id);
      this.powiadomUi();
      return true;
    } catch (blad) {
      this.rozmowa = oznaczWyslana(this.rozmowa, id, false);
      if (!this.skrzynka.some((w) => w.id === id)) this.skrzynka.push({ id, tekst, rozmowaId });
      this.powiadomUi();
      this.zglosBlad(blad);
      return false;
    }
  }

  private zglosBlad(blad: unknown): void {
    if (blad instanceof BladRdzenia) {
      if (blad.offline) this.ustawPolaczenie('offline');
      else this.toast(blad.message, 'blad');
    } else {
      this.toast(tytulZBledu(blad, TEKST.ogolne.bladDzialania), 'blad');
    }
  }

  async ponowWiadomosc(id: string): Promise<void> {
    const w = this.skrzynka.find((x) => x.id === id);
    if (!w) return;
    let rozmowaId = w.rozmowaId || this.rozmowa.rozmowaId;
    if (!rozmowaId) {
      try {
        const nowa = await this.klient.zalozRozmowe(w.tekst.slice(0, 60));
        rozmowaId = nowa.conversationId;
        this.rozmowa = { ...this.rozmowa, rozmowaId };
        this.zapamietajRozmowe(rozmowaId);
      } catch (blad) { this.zglosBlad(blad); return; }
    }
    this.rozmowa = { ...this.rozmowa, dymki: this.rozmowa.dymki.map((d) => (d.id === id ? { ...d, stan: 'wysylanie' } : d)) };
    this.powiadomUi();
    await this.wyslijJedna(id, w.tekst, rozmowaId);
  }

  private async wyslijSkrzynke(): Promise<void> {
    if (this.wysylkaSkrzynki) return;
    this.wysylkaSkrzynki = true;
    try {
      for (const w of [...this.skrzynka]) {
        if (!(await this.wyslijJedna(w.id, w.tekst, w.rozmowaId || this.rozmowa.rozmowaId || ''))) break;
      }
    } finally {
      this.wysylkaSkrzynki = false;
    }
  }
}
