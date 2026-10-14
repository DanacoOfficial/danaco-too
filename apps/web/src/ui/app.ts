// Powłoka aplikacji: stan, połączenie ze strumieniem zdarzeń, nawigacja i układ okna (wg makiety too-02).
import type { ChatChunk, ChatEnd, Envelope, SystemSnapshot } from '@danaco-too/contract';
import { BladRdzenia, KlientRdzenia } from '../core/klient.ts';
import { MagazynIndexedDb, type Magazyn, type Tozsamosc } from '../core/magazyn.ts';
import { generujPare, kluczPublicznyBase64, obslugujeEd25519 } from '../core/podpis.ts';
import { losowyId } from '../core/kodowanie.ts';
import {
  czasKrotki, dodajWiadomoscUzytkownika, opoznieniePonowienMs, oznaczWyslana, pustaRozmowa, zHistorii, zakonczOdpowiedz,
  zastosujFragment, type StanRozmowy,
} from '../core/rozmowa.ts';
import { esc, ikona, plakietka } from './html.ts';
import { przelaczMotyw } from './motyw.ts';
import type { Aplikacja, MontujEkran, NazwaEkranu, Odmontuj, StanPolaczenia } from './typy.ts';
import { montujParowanie } from './ekran-parowanie.ts';
import { montujRozmowe } from './ekran-rozmowa.ts';
import { montujHistorie } from './ekran-historia.ts';
import { montujDecyzje } from './ekran-decyzje.ts';
import { montujUstawienia } from './ekran-ustawienia.ts';
import { montujDziennik } from './ekran-dziennik.ts';
import { montujAplikacje } from './ekran-aplikacje.ts';

interface PozycjaNawigacji {
  ekran: NazwaEkranu;
  nazwa: string;
  ikona: string;
  montuj: MontujEkran;
  panel: boolean;
}

const POZYCJE: PozycjaNawigacji[] = [
  { ekran: 'rozmowa', nazwa: 'Rozmowa', ikona: 'czat', montuj: montujRozmowe, panel: true },
  { ekran: 'historia', nazwa: 'Historia', ikona: 'zegar', montuj: montujHistorie, panel: false },
  { ekran: 'decyzje', nazwa: 'Decyzje', ikona: 'decyzja', montuj: montujDecyzje, panel: false },
  { ekran: 'dziennik', nazwa: 'Dziennik', ikona: 'lista', montuj: montujDziennik, panel: false },
  { ekran: 'aplikacje', nazwa: 'Aplikacje', ikona: 'pobierz', montuj: montujAplikacje, panel: false },
];
const POZYCJA_USTAWIEN: PozycjaNawigacji = { ekran: 'ustawienia', nazwa: 'Ustawienia', ikona: 'ustaw', montuj: montujUstawienia, panel: false };

const KLUCZ_ROZMOWY = 'too-rozmowa';
const OKNO_BEZ_AKTYWNOSCI_MS = 35_000;

function czekaj(ms: number, sygnal: AbortSignal): Promise<void> {
  return new Promise((rozwiaz) => {
    const t = setTimeout(rozwiaz, ms);
    sygnal.addEventListener('abort', () => { clearTimeout(t); rozwiaz(); }, { once: true });
  });
}

export class AplikacjaToo implements Aplikacja {
  readonly klient: KlientRdzenia;
  tozsamosc: Tozsamosc | null = null;
  polaczenie: StanPolaczenia = 'laczenie';
  migawka: SystemSnapshot | null = null;
  rozmowa: StanRozmowy = pustaRozmowa;
  wersjaRdzenia = '';
  pierwszaDecyzja: { id: string; title: string } | null = null;

  private korzen!: HTMLElement;
  private magazyn: Magazyn;
  private sluchacze = new Set<(k: Envelope) => void>();
  private sluchaczeZmian = new Set<() => void>();
  private odmontujEkran: Odmontuj | null = null;
  private ekranBiezacy: NazwaEkranu | null = null;
  private zatrzymany = false;
  private sterowanie: AbortController | null = null;
  private ostatniSeq: number | null = null;
  private aktywnosc = Date.now();
  private skrzynka: { id: string; tekst: string; rozmowaId: string }[] = [];
  private wysylkaSkrzynki = false;
  private zegary: number[] = [];
  private pobieranieStanu = false;
  private bylaPrzerwa = false;

  constructor(klient: KlientRdzenia = new KlientRdzenia(''), magazyn: Magazyn = new MagazynIndexedDb()) {
    this.klient = klient;
    this.magazyn = magazyn;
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
    const ramka = document.createElement('div');
    ramka.className = 'too-pc too-okno';
    ramka.innerHTML = `
      <div class="too-pc-belka"><span class="too-logo"><span class="too-logo-znak">${ikona('asystent')}</span><span>danaco <b>too</b></span></span><span class="too-sp"></span>
        <button type="button" data-akcja="motyw" aria-label="Przełącz motyw jasny/ciemny" title="Przełącz motyw">${ikona('motyw')}</button></div>
      <div class="too-pc-cialo"><div class="too-glowny" id="ekran-korzen"></div></div>`;
    this.korzen.append(ramka);
    ramka.querySelector('[data-akcja=motyw]')!.addEventListener('click', () => przelaczMotyw());
    montujParowanie(this, ramka.querySelector<HTMLElement>('#ekran-korzen')!, komunikat);
  }

  /** Generuje klucz Ed25519 (niewyeksportowywalny), rejestruje urządzenie kodem jednorazowym i zapisuje tożsamość. */
  async sparuj(kod: string, nazwa: string): Promise<void> {
    if (!obslugujeEd25519()) throw new Error('Ta przeglądarka nie obsługuje podpisów Ed25519 w WebCrypto.');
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
    try { localStorage.removeItem(KLUCZ_ROZMOWY); } catch { /* brak magazynu */ }
    this.pokazParowanie('Urządzenie zostało usunięte z tej przeglądarki. Aby korzystać z Danaco Too, sparuj je ponownie.');
  }

  // --- powłoka ---
  private zbudujPowloke(): void {
    this.korzen.innerHTML = '';
    const okno = document.createElement('div');
    okno.className = 'too-pc too-okno';
    const nawigacja = [...POZYCJE, POZYCJA_USTAWIEN];
    const link = (p: PozycjaNawigacji): string =>
      `<a href="#/${p.ekran}" data-ekran="${p.ekran}" aria-label="${esc(p.nazwa)}" title="${esc(p.nazwa)}">${ikona(p.ikona)}<span class="too-szyna-nazwa">${esc(p.nazwa)}</span></a>`;
    okno.innerHTML = `
      <div class="too-pc-belka"><span class="too-logo"><span class="too-logo-znak">${ikona('asystent')}</span><span>danaco <b>too</b></span></span><span class="too-sp"></span>
        <span id="belka-stan"></span>
        <button type="button" data-akcja="motyw" aria-label="Przełącz motyw jasny/ciemny" title="Przełącz motyw">${ikona('motyw')}</button></div>
      <div class="too-pc-cialo">
        <nav class="too-szyna" aria-label="Główna">${nawigacja.filter((p) => p.ekran !== 'ustawienia').map(link).join('')}<span style="flex:1"></span>${link(POZYCJA_USTAWIEN)}</nav>
        <div class="too-glowny" style="flex-direction:row">
          <main class="too-kol" style="flex:1" id="ekran-korzen"></main>
          <aside class="too-kol too-kol--b too-teraz" style="width:250px" aria-label="Kontekst" id="panel-teraz" hidden></aside>
        </div>
      </div>
      <div class="too-toasty" id="toasty" aria-live="polite"></div>`;
    this.korzen.append(okno);
    okno.querySelector('[data-akcja=motyw]')!.addEventListener('click', () => przelaczMotyw());
    this.naZmianie(() => { this.rysujBelke(); this.rysujPanel(); });
    this.rysujBelke();
    this.rysujPanel();
  }

  private rysujBelke(): void {
    const el = this.korzen.querySelector('#belka-stan');
    if (!el) return;
    el.innerHTML = this.polaczenie === 'ok'
      ? plakietka('ok', 'ok', 'Połączono')
      : this.polaczenie === 'laczenie'
        ? plakietka('info', 'wifi', 'Łączenie…')
        : plakietka('uwaga', 'wifi', 'Offline');
  }

  private rysujPanel(): void {
    const panel = this.korzen.querySelector<HTMLElement>('#panel-teraz');
    if (!panel) return;
    const m = this.migawka;
    const decyzja = m && m.pendingDecisions > 0
      ? `<div class="too-karta too-dec"><h3>Decyzja</h3><small>${esc(this.pierwszaDecyzja?.title ?? `Oczekujące: ${m.pendingDecisions}`)}</small><button class="too-btn too-btn--decyzja" data-akcja="decyzje">Otwórz</button></div>`
      : `<div class="too-karta"><h3>Decyzje</h3><small>Brak decyzji do podjęcia.</small></div>`;
    panel.innerHTML = `
      <div class="too-nag"><h3>Teraz</h3></div>
      <div class="too-tresc">
        <div class="too-karta"><h3>${ikona('agent', true)} Agenci</h3>
          <div class="too-met"><span>Pracuje</span><b>${m ? m.activeAgents : '–'}</b></div>
          <div class="too-met"><span>Czeka</span><b>${m ? m.pendingJobs : '–'}</b></div></div>
        <div class="too-karta"><h3>${ikona('serwer', true)} Rdzeń</h3>
          <div class="too-met"><span>Połączenie</span>${this.polaczenie === 'ok' ? plakietka('ok', 'ok', 'OK') : this.polaczenie === 'laczenie' ? plakietka('info', 'wifi', 'Łączenie') : plakietka('uwaga', 'wifi', 'Offline')}</div>
          <div class="too-met"><span>Wersja</span><b>${esc(this.wersjaRdzenia || '–')}</b></div>
          <div class="too-met"><span>Rozmowy</span><b>${m ? m.conversations : '–'}</b></div></div>
        ${decyzja}
      </div>`;
    panel.querySelector('[data-akcja=decyzje]')?.addEventListener('click', () => this.idz('decyzje'));
  }

  private odmontujBiezacy(): void {
    this.odmontujEkran?.();
    this.odmontujEkran = null;
    this.ekranBiezacy = null;
  }

  private pokazEkran(): void {
    if (!this.tozsamosc) return;
    const nazwa = (location.hash.replace(/^#\/?/, '').split('?')[0] || 'rozmowa') as NazwaEkranu;
    const pozycja = [...POZYCJE, POZYCJA_USTAWIEN].find((p) => p.ekran === nazwa) ?? POZYCJE[0]!;
    const korzen = this.korzen.querySelector<HTMLElement>('#ekran-korzen');
    if (!korzen) return;
    if (this.ekranBiezacy === pozycja.ekran) return;
    this.odmontujBiezacy();
    this.ekranBiezacy = pozycja.ekran;
    korzen.innerHTML = '';
    for (const a of this.korzen.querySelectorAll<HTMLElement>('.too-szyna a')) {
      if (a.dataset['ekran'] === pozycja.ekran) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    const panel = this.korzen.querySelector<HTMLElement>('#panel-teraz');
    if (panel) panel.hidden = !pozycja.panel;
    this.odmontujEkran = pozycja.montuj(this, korzen) ?? null;
    document.title = `${pozycja.nazwa} · Danaco Too`;
  }

  idz(ekran: NazwaEkranu): void {
    if (location.hash === `#/${ekran}`) { this.ekranBiezacy = null; this.pokazEkran(); }
    else location.hash = `#/${ekran}`;
  }

  toast(tekst: string, rodzaj: 'info' | 'blad' = 'info'): void {
    const kontener = this.korzen.querySelector('#toasty');
    if (!kontener) return;
    const el = document.createElement('div');
    el.className = `too-toast${rodzaj === 'blad' ? ' too-toast--blad' : ''}`;
    el.setAttribute('role', rodzaj === 'blad' ? 'alert' : 'status');
    el.textContent = tekst;
    kontener.append(el);
    setTimeout(() => el.remove(), 6000);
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
    if (stan === 'offline') this.bylaPrzerwa = true;
    this.polaczenie = stan;
    this.powiadomOZmianie();
  }

  private zatrzymajPolaczenie(): void {
    this.zatrzymany = true;
    this.sterowanie?.abort();
    for (const z of this.zegary) clearInterval(z);
    this.zegary = [];
    this.sluchaczeZmian.clear();
    this.sluchacze.clear();
  }

  private ponowPolaczenie(): void {
    this.sterowanie?.abort();
  }

  private async petlaStrumienia(): Promise<void> {
    let proba = 0;
    while (this.tozsamosc && !this.zatrzymany) {
      const sterowanie = new AbortController();
      this.sterowanie = sterowanie;
      this.aktywnosc = Date.now();
      try {
        await this.klient.strumien(this.ostatniSeq, (k) => this.obsluz(k), sterowanie.signal, () => { proba = 0; this.aktywnosc = Date.now(); });
      } catch (blad) {
        if (blad instanceof BladRdzenia && (blad.kod === 'E_DEVICE_REVOKED' || blad.status === 401)) {
          this.pokazParowanie(blad.kod === 'E_DEVICE_REVOKED'
            ? 'To urządzenie zostało odwołane przez Danaco Official. Sparuj je ponownie nowym kodem.'
            : 'Rdzeń nie rozpoznaje tego urządzenia. Sparuj je ponownie nowym kodem.');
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
        break;
      }
      case 'error':
        if (ladunek['code'] === 'E_RESUME_GAP') { this.ostatniSeq = null; void this.przeladujRozmowe(); void this.odswiezStan(); }
        break;
      case 'notify.created':
        this.toast(String(ladunek['title'] ?? 'Nowe powiadomienie'));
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
      if (this.polaczenie === 'offline') this.ponowPolaczenie();
      this.powiadomOZmianie();
    } catch (blad) {
      if (blad instanceof BladRdzenia && blad.offline) this.ustawPolaczenie('offline');
    } finally {
      this.pobieranieStanu = false;
    }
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

  async otworzRozmowe(id: string): Promise<void> {
    const historia = await this.klient.historia(id);
    const niewyslane = this.rozmowa.rozmowaId === id ? this.rozmowa.dymki.filter((d) => d.rola === 'user' && (d.stan === 'blad' || d.stan === 'wysylanie')) : [];
    this.rozmowa = zHistorii(id, historia.items);
    this.rozmowa = { ...this.rozmowa, dymki: [...this.rozmowa.dymki, ...niewyslane] };
    this.zapamietajRozmowe(id);
    this.powiadomOZmianie();
    for (const f of this.sluchacze) f({ type: 'ui.rozmowa', id: '', sessionId: '', payload: {}, status: 'ok', timestamp: new Date().toISOString() });
  }

  nowaRozmowa(): void {
    this.rozmowa = pustaRozmowa;
    this.zapamietajRozmowe(null);
    for (const f of this.sluchacze) f({ type: 'ui.rozmowa', id: '', sessionId: '', payload: {}, status: 'ok', timestamp: new Date().toISOString() });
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
        this.zglosBlad(blad);
        return;
      }
    }
    this.rozmowa = dodajWiadomoscUzytkownika(this.rozmowa, id, czysty, czasKrotki(new Date().toISOString()));
    this.powiadomUi();
    await this.wyslijJedna(id, czysty, this.rozmowa.rozmowaId!);
  }

  private powiadomUi(): void {
    for (const f of this.sluchacze) f({ type: 'ui.rozmowa', id: '', sessionId: '', payload: {}, status: 'ok', timestamp: new Date().toISOString() });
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
      this.toast('Nie udało się wykonać działania.', 'blad');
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
