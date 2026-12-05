// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Sterownik rozmowy panelu: ten sam kanał i te same trasy co klient webowy — WebSocket /ws jako główny (wyzwanie
// auth.challenge podpisane kluczem urządzenia, wznowienie lastEventId), SSE GET /api/events jako zapas,
// POST /api/conversations i /api/conversations/{id}/messages do wysyłki. Reduktory dymków z apps/web/src/core/conversation.ts.
import type { ChatChunk, ChatEnd, DeviceAction, DeviceActionResult, Envelope } from '@danaco-too/contract';
import { wykonajDzialanie, type AdapterPrzegladarki } from './executor.ts';
import { LicznikOdmowPodpisu, bladAutoryzacjiKanalu, reakcjaNaBlad } from '../../../web/src/core/client.ts';
import { przesuniecieZegara } from '../../../web/src/core/time.ts';
import { losowyId } from '../../../web/src/core/encoding.ts';
import {
  czasKrotki, dodajWiadomoscUzytkownika, opoznieniePonowienMs, oznaczWyslana, pustaRozmowa, zHistorii, zakonczOdpowiedz,
  zastosujFragment, type StanRozmowy,
} from '../../../web/src/core/conversation.ts';
import { BladKanaluWs, uruchomKanalWs, type FabrykaGniazda } from '../../../web/src/core/ws.ts';
import { BladRdzenia, type KlientRdzenia, type Tozsamosc } from './session.ts';
import { TEKST } from '../../../web/src/text/pl.ts';
import { adresKanaluWs } from './environment.ts';

export type StanPolaczenia = 'laczenie' | 'ok' | 'offline';
export type Transport = 'ws' | 'sse' | null;

const KLUCZ_ROZMOWY = 'too-rozmowa';
const OKNO_BEZ_AKTYWNOSCI_MS = 35_000;
const PRZERWA_NA_WS_MS = 60_000;

function czekaj(ms: number, sygnal: AbortSignal): Promise<void> {
  return new Promise((rozwiaz) => {
    const t = setTimeout(rozwiaz, ms);
    sygnal.addEventListener('abort', () => { clearTimeout(t); rozwiaz(); }, { once: true });
  });
}

export interface ZdarzeniaSterownika {
  zmiana: () => void;
  blad: (tekst: string) => void;
  /** Rdzeń odwołał urządzenie (E_DEVICE_REVOKED / WS 4403) — panel wraca do logowania. Odmowa podpisu (401) tego nie wywołuje. */
  wylogowano: (powod: string) => void;
  /** Koniec odpowiedzi asystenta (chat.end) — tekst ostatniego dymka asystenta i powód zakończenia. */
  koniecOdpowiedzi?: (tekst: string, powod: string) => void;
}

/**
 * Wykonawca narzędzi urządzeń target=browser (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): adapter wykonuje działanie w aktywnej karcie, `wyslij` odsyła
 * device.action.result do rdzenia. Przekazywany opcjonalnie — bez niego sterownik ignoruje koperty device.action.
 */
export interface WykonawcaDzialan {
  adapter: AdapterPrzegladarki;
  wyslij: (wynik: DeviceActionResult) => Promise<void>;
}

export class SterownikRozmowy {
  rozmowa: StanRozmowy = pustaRozmowa;
  polaczenie: StanPolaczenia = 'laczenie';
  transport: Transport = null;
  wysylanie = false;

  private zatrzymany = false;
  private sterowanie: AbortController | null = null;
  private ostatniSeq: number | null = null;
  private aktywnosc = Date.now();
  private wsOdCzasu = 0;
  private wCyklu = false;
  private bylaPrzerwa = false;
  private zegar: ReturnType<typeof setInterval> | null = null;
  private skrzynka: { id: string; tekst: string; rozmowaId: string }[] = [];
  /** Rośnie przy każdej zmianie tożsamości rozmowy z inicjatywy użytkownika (założenie, nowa, otwarcie). Wczytanie ostatniej
   *  rozmowy ze startu stosuje wynik tylko, gdy token się nie zmienił — inaczej nadpisałoby świeżo założoną/otwartą rozmowę. */
  private tokenRozmowy = 0;
  /** Trwające zakładanie rozmowy — dwa szybkie „wyślij” przy pustej rozmowie dzielą jedno zalozRozmowe (bez dubla). */
  private zakladanie: Promise<string> | null = null;
  /** Trwa opróżnianie skrzynki — drugie stream.ready w trakcie nie zaczyna równoległego przebiegu (inaczej osierocony wpis zakłada dwie rozmowy). */
  private wysylkaSkrzynki = false;

  private readonly klient: KlientRdzenia;
  private readonly tozsamosc: Tozsamosc;
  private readonly zdarzenia: ZdarzeniaSterownika;
  private readonly fabrykaWs: FabrykaGniazda | undefined;
  private readonly wykonawca: WykonawcaDzialan | undefined;

  constructor(klient: KlientRdzenia, tozsamosc: Tozsamosc, zdarzenia: ZdarzeniaSterownika, fabrykaWs?: FabrykaGniazda, wykonawca?: WykonawcaDzialan) {
    this.klient = klient;
    this.tozsamosc = tozsamosc;
    this.zdarzenia = zdarzenia;
    this.fabrykaWs = fabrykaWs;
    this.wykonawca = wykonawca;
  }

  start(): void {
    this.zatrzymany = false;
    void this.wczytajOstatnia();
    void this.petla();
    this.zegar = setInterval(() => {
      // Niezależnie od stanu „ok”: połączenie, które utknęło przed gotowością, też jest zrywane (poza oczekiwaniem na ponowienie).
      if (this.wCyklu && Date.now() - this.aktywnosc > OKNO_BEZ_AKTYWNOSCI_MS) this.sterowanie?.abort();
    }, 10_000);
  }

  stop(): void {
    this.zatrzymany = true;
    this.sterowanie?.abort();
    if (this.zegar) clearInterval(this.zegar);
    this.zegar = null;
  }

  ponow(): void {
    this.sterowanie?.abort();
  }

  private ustawPolaczenie(stan: StanPolaczenia): void {
    if (this.polaczenie === stan) return;
    if (stan === 'offline') { this.bylaPrzerwa = true; this.transport = null; }
    this.polaczenie = stan;
    this.zdarzenia.zmiana();
  }

  private async cykl(sterowanie: AbortController, naGotowe: () => void): Promise<void> {
    if (typeof WebSocket !== 'undefined' && Date.now() >= this.wsOdCzasu) {
      try {
        await uruchomKanalWs(
          {
            adres: adresKanaluWs(), deviceId: this.tozsamosc.deviceId!, prywatny: this.tozsamosc.klucze.prywatny,
            ostatnieId: this.ostatniSeq, fabryka: this.fabrykaWs, naAktywnosc: () => { this.aktywnosc = Date.now(); },
          },
          (k) => this.obsluz(k), sterowanie.signal, () => { this.transport = 'ws'; naGotowe(); },
        );
        return;
      } catch (blad) {
        if (!(blad instanceof BladKanaluWs)) return;
        const autoryzacja = bladAutoryzacjiKanalu(blad);
        if (autoryzacja) throw autoryzacja; // 4403 → odwołane; 4401 przed gotowością → odmowa podpisu (po gotowości: zwykłe rozłączenie)
        if (!blad.przedGotowoscia) return;
        this.wsOdCzasu = Date.now() + PRZERWA_NA_WS_MS; // WebSocket niedostępny (np. pośrednik bez /ws) — zapas SSE
      }
    }
    if (sterowanie.signal.aborted) return;
    await this.klient.strumien(this.ostatniSeq, (k) => this.obsluz(k), sterowanie.signal,
      () => { this.transport = 'sse'; naGotowe(); }, () => { this.aktywnosc = Date.now(); });
  }

  private async petla(): Promise<void> {
    let proba = 0;
    const odmowy = new LicznikOdmowPodpisu();
    while (!this.zatrzymany) {
      const sterowanie = new AbortController();
      this.sterowanie = sterowanie;
      this.aktywnosc = Date.now();
      const przesuniecieNaStarcie = przesuniecieZegara();
      this.wCyklu = true;
      try {
        await this.cykl(sterowanie, () => { proba = 0; odmowy.reset(); this.aktywnosc = Date.now(); });
      } catch (blad) {
        const reakcja = reakcjaNaBlad(blad);
        if (reakcja === 'odwolane') {
          this.stop();
          this.zdarzenia.wylogowano('To urządzenie zostało odwołane przez Danaco Official. Zaloguj się ponownie nowym kodem.');
          return;
        }
        if (reakcja === 'odmowa-podpisu') {
          // 401 / 4401 nie wylogowuje: najczęściej to zegar urządzenia (klient poprawia go z nagłówka Date) albo uśpienie
          // komputera. Ponawiamy z opóźnieniem; seria odmów przy skorygowanym zegarze kończy się tylko propozycją ponownego parowania.
          if (odmowy.odmowa(przesuniecieZegara() !== przesuniecieNaStarcie)) this.zdarzenia.blad(TEKST.parowanie.proponujPonowneParowanie);
        }
      } finally {
        this.wCyklu = false;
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
        if (this.rozmowa.rozmowaId) {
          if (this.bylaPrzerwa && ladunek['resumed'] !== true) void this.przeladuj();
        } else {
          void this.wczytajOstatnia(); // start offline nie zdążył wczytać ostatniej rozmowy — ponów po gotowości kanału
        }
        this.bylaPrzerwa = false;
        void this.wyslijSkrzynke();
        break;
      case 'chat.chunk': {
        const c = ladunek as unknown as ChatChunk;
        this.rozmowa = zastosujFragment(this.rozmowa, c.conversationId, c.index, c.text, czasKrotki(koperta.timestamp));
        break;
      }
      case 'chat.end': {
        const k = ladunek as unknown as ChatEnd;
        this.rozmowa = zakonczOdpowiedz(this.rozmowa, k.conversationId, k.reason, czasKrotki(koperta.timestamp));
        if (k.conversationId === this.rozmowa.rozmowaId) {
          const odpowiedz = [...this.rozmowa.dymki].reverse().find((d) => d.rola === 'assistant');
          this.zdarzenia.koniecOdpowiedzi?.(odpowiedz?.tekst ?? '', k.reason);
        }
        break;
      }
      case 'device.action':
        // Narzędzie modelu target=browser: koperta dociera wyłącznie kanałem uwierzytelnionym podpisem urządzenia, a rdzeń
        // wysyła ją tylko w turze właściciela (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkty „Wykonanie narzędzi” i „Jedyne zabezpieczenie, które zostaje”). Wykonujemy i odsyłamy wynik; stan rozmowy się nie zmienia.
        void this.wykonajDzialanie(ladunek as unknown as DeviceAction);
        return;
      case 'error':
        if (ladunek['code'] === 'E_RESUME_GAP') { this.ostatniSeq = null; void this.przeladuj(); }
        break;
      default:
        return;
    }
    this.zdarzenia.zmiana();
  }

  /** Wykonuje kopertę device.action wykonawcą przeglądarki i odsyła device.action.result. Błędy narzędzia mieszczą się w wyniku (ok=false). */
  private async wykonajDzialanie(akcja: DeviceAction): Promise<void> {
    const wyk = this.wykonawca;
    if (!wyk || !akcja?.actionId) return; // bez wykonawcy ignorujemy (np. panel bez uprawnień); brak actionId = koperta nie do nas
    const wynik = await wykonajDzialanie(akcja, wyk.adapter);
    try {
      await wyk.wyslij(wynik);
    } catch (blad) {
      this.zglos(blad);
    }
  }

  // --- rozmowa ---
  private async zapamietaj(id: string | null): Promise<void> {
    if (id) await chrome.storage.local.set({ [KLUCZ_ROZMOWY]: id }).catch(() => undefined);
    else await chrome.storage.local.remove(KLUCZ_ROZMOWY).catch(() => undefined);
  }

  private async wczytajOstatnia(): Promise<void> {
    const token = this.tokenRozmowy;
    const id = (await chrome.storage.local.get(KLUCZ_ROZMOWY).catch(() => ({} as Record<string, unknown>)))[KLUCZ_ROZMOWY];
    if (typeof id !== 'string' || !id) return;
    let historia: Awaited<ReturnType<KlientRdzenia['historiaPelna']>>;
    try {
      historia = await this.klient.historiaPelna(id);
    } catch {
      return; // brak sieci na starcie — ponowimy po stream.ready, dopóki rozmowaId jest null
    }
    // Nie nadpisuj, jeśli w międzyczasie użytkownik założył/otworzył rozmowę (token) albo rozmowa już ma identyfikator.
    if (this.tokenRozmowy !== token || this.rozmowa.rozmowaId) return;
    this.rozmowa = zHistorii(id, historia.items);
    this.zdarzenia.zmiana();
  }

  private async przeladuj(): Promise<void> {
    if (this.rozmowa.rozmowaId) await this.otworz(this.rozmowa.rozmowaId).catch(() => undefined);
    else await this.wczytajOstatnia();
  }

  async otworz(id: string): Promise<void> {
    const historia = await this.klient.historiaPelna(id);
    this.porzucOsierocone();
    const niewyslane = this.rozmowa.rozmowaId === id ? this.rozmowa.dymki.filter((d) => d.rola === 'user' && (d.stan === 'blad' || d.stan === 'wysylanie')) : [];
    const z = zHistorii(id, historia.items);
    this.rozmowa = { ...z, dymki: [...z.dymki, ...niewyslane] };
    this.tokenRozmowy += 1; // otwarcie z inicjatywy użytkownika — startowe wczytanie nie może tego nadpisać
    await this.zapamietaj(id);
    this.zdarzenia.zmiana();
  }

  nowa(): void {
    this.porzucOsierocone();
    this.rozmowa = pustaRozmowa;
    this.tokenRozmowy += 1;
    void this.zapamietaj(null);
    this.zdarzenia.zmiana();
  }

  /** Zakłada rozmowę dla pustego panelu; współbieżne „wyślij” dzielą jedno zalozRozmowe (bez dubla). Zwraca jej identyfikator. */
  private zapewnijRozmowe(tytul: string): Promise<string> {
    if (this.rozmowa.rozmowaId) return Promise.resolve(this.rozmowa.rozmowaId);
    if (!this.zakladanie) {
      this.zakladanie = (async () => {
        const nowa = await this.klient.zalozRozmowe(tytul.slice(0, 60));
        this.rozmowa = { ...this.rozmowa, rozmowaId: nowa.conversationId };
        this.tokenRozmowy += 1;
        await this.zapamietaj(nowa.conversationId);
        // Wcześniejsze, nieudane wpisy tej samej (pustej) rozmowy należą już do założonej rozmowy.
        for (const w of this.skrzynka) if (!w.rozmowaId) w.rozmowaId = nowa.conversationId;
        return nowa.conversationId;
      })();
      void this.zakladanie.catch(() => undefined).finally(() => { this.zakladanie = null; });
    }
    return this.zakladanie;
  }

  /** Wysyła wiadomość; `tytul` — tytuł nowej rozmowy (bez bloku danych strony). */
  async wyslij(tekst: string, tytul?: string): Promise<boolean> {
    const czysty = tekst.trim();
    if (!czysty) return false;
    const id = losowyId();
    if (!this.rozmowa.rozmowaId) {
      try {
        await this.zapewnijRozmowe(tytul ?? czysty);
      } catch (blad) {
        this.rozmowa = oznaczWyslana(dodajWiadomoscUzytkownika(this.rozmowa, id, czysty, czasKrotki(new Date().toISOString())), id, false);
        this.skrzynka.push({ id, tekst: czysty, rozmowaId: '' });
        this.zglos(blad);
        this.zdarzenia.zmiana();
        return false;
      }
    }
    this.rozmowa = dodajWiadomoscUzytkownika(this.rozmowa, id, czysty, czasKrotki(new Date().toISOString()));
    this.zdarzenia.zmiana();
    return this.wyslijJedna(id, czysty, this.rozmowa.rozmowaId!);
  }

  private async wyslijJedna(id: string, tekst: string, rozmowaId: string): Promise<boolean> {
    if (!rozmowaId) return false; // nigdy nie wołamy API z pustym identyfikatorem rozmowy
    try {
      await this.klient.wyslij(rozmowaId, tekst, id);
      this.rozmowa = oznaczWyslana(this.rozmowa, id, true);
      this.skrzynka = this.skrzynka.filter((w) => w.id !== id);
      this.zdarzenia.zmiana();
      return true;
    } catch (blad) {
      this.rozmowa = oznaczWyslana(this.rozmowa, id, false);
      if (!this.skrzynka.some((w) => w.id === id)) this.skrzynka.push({ id, tekst, rozmowaId });
      this.zglos(blad);
      this.zdarzenia.zmiana();
      return false;
    }
  }

  /**
   * Zakłada rozmowę dla wpisu skrzynki bez rozmowy i wiąże go z nią. Jeśli panel jest nadal w pustej rozmowie (do niej należy
   * dymek wpisu), przejmuje ona założoną rozmowę. Nie używa bieżącej rozmowy — mogła się zmienić od porażki wysyłki.
   */
  private async zwiazZRozmowa(w: { id: string; tekst: string; rozmowaId: string }): Promise<string> {
    const nowa = await this.klient.zalozRozmowe(w.tekst.slice(0, 60));
    w.rozmowaId = nowa.conversationId;
    if (!this.rozmowa.rozmowaId) {
      this.rozmowa = { ...this.rozmowa, rozmowaId: nowa.conversationId };
      await this.zapamietaj(nowa.conversationId);
    }
    return nowa.conversationId;
  }

  /** Porzuca wpisy skrzynki bez rozmowy (ich dymki żyły w pustej rozmowie, którą opuszczamy) i informuje o tym. */
  private porzucOsierocone(): void {
    const przed = this.skrzynka.length;
    this.skrzynka = this.skrzynka.filter((w) => w.rozmowaId);
    if (this.skrzynka.length < przed) this.zdarzenia.blad(TEKST.rozmowa.porzuconoNiewyslane);
  }

  async ponowWiadomosc(id: string): Promise<void> {
    const w = this.skrzynka.find((x) => x.id === id);
    if (!w) return;
    let rozmowaId = w.rozmowaId;
    if (!rozmowaId) {
      try { rozmowaId = await this.zwiazZRozmowa(w); } catch (blad) { this.zglos(blad); return; }
    }
    this.rozmowa = { ...this.rozmowa, dymki: this.rozmowa.dymki.map((d) => (d.id === id ? { ...d, stan: 'wysylanie' } : d)) };
    this.zdarzenia.zmiana();
    await this.wyslijJedna(id, w.tekst, rozmowaId);
  }

  private async wyslijSkrzynke(): Promise<void> {
    if (this.wysylkaSkrzynki) return; // bez reentrancji: osierocony wpis (bez rozmowaId) nie może założyć dwóch rozmów równolegle
    this.wysylkaSkrzynki = true;
    try {
      for (const w of [...this.skrzynka]) {
        if (!this.skrzynka.includes(w)) continue; // porzucony w trakcie wysyłki
        let rozmowaId = w.rozmowaId;
        if (!rozmowaId) {
          try { rozmowaId = await this.zwiazZRozmowa(w); } catch (blad) { this.zglos(blad); continue; }
        }
        await this.wyslijJedna(w.id, w.tekst, rozmowaId); // błąd jednej pozycji nie wstrzymuje kolejnych
      }
    } finally {
      this.wysylkaSkrzynki = false;
    }
  }

  private zglos(blad: unknown): void {
    if (blad instanceof BladRdzenia) {
      if (blad.offline) this.ustawPolaczenie('offline');
      else this.zdarzenia.blad(blad.message);
    } else {
      this.zdarzenia.blad('Nie udało się wykonać działania.');
    }
  }
}
