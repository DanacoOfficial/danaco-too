// Sterownik rozmowy panelu: ten sam kanał i te same trasy co klient webowy — WebSocket /ws jako główny (wyzwanie
// auth.challenge podpisane kluczem urządzenia, wznowienie lastEventId), SSE GET /api/zdarzenia jako zapas,
// POST /api/rozmowy i /api/rozmowy/{id}/wiadomosci do wysyłki. Reduktory dymków z apps/web/src/core/rozmowa.ts.
import type { ChatChunk, ChatEnd, Envelope } from '@danaco-too/contract';
import { losowyId } from '../../../web/src/core/kodowanie.ts';
import {
  czasKrotki, dodajWiadomoscUzytkownika, opoznieniePonowienMs, oznaczWyslana, pustaRozmowa, zHistorii, zakonczOdpowiedz,
  zastosujFragment, type StanRozmowy,
} from '../../../web/src/core/rozmowa.ts';
import { BladKanaluWs, uruchomKanalWs, type FabrykaGniazda } from '../../../web/src/core/ws.ts';
import { BladRdzenia, type KlientRdzenia, type Tozsamosc } from './sesja.ts';
import { adresKanaluWs } from './srodowisko.ts';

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
  /** Rdzeń nie zna urządzenia albo je odwołał — panel wraca do logowania. */
  wylogowano: (powod: string) => void;
  /** Koniec odpowiedzi asystenta (chat.end) — tekst ostatniego dymka asystenta i powód zakończenia. */
  koniecOdpowiedzi?: (tekst: string, powod: string) => void;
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
  private bylaPrzerwa = false;
  private zegar: ReturnType<typeof setInterval> | null = null;
  private skrzynka: { id: string; tekst: string; rozmowaId: string }[] = [];

  constructor(
    private readonly klient: KlientRdzenia,
    private readonly tozsamosc: Tozsamosc,
    private readonly zdarzenia: ZdarzeniaSterownika,
    private readonly fabrykaWs?: FabrykaGniazda,
  ) {}

  start(): void {
    this.zatrzymany = false;
    void this.wczytajOstatnia();
    void this.petla();
    this.zegar = setInterval(() => {
      if (this.polaczenie === 'ok' && Date.now() - this.aktywnosc > OKNO_BEZ_AKTYWNOSCI_MS) this.sterowanie?.abort();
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
        if (blad instanceof BladKanaluWs && (blad.kod === 4401 || blad.kod === 4403)) {
          throw new BladRdzenia(blad.kod === 4403 ? 'E_DEVICE_REVOKED' : 'E_UNAUTHORIZED', blad.message, 401);
        }
        if (!(blad instanceof BladKanaluWs) || !blad.przedGotowoscia) return;
        this.wsOdCzasu = Date.now() + PRZERWA_NA_WS_MS; // WebSocket niedostępny (np. pośrednik bez /ws) — zapas SSE
      }
    }
    if (sterowanie.signal.aborted) return;
    await this.klient.strumien(this.ostatniSeq, (k) => this.obsluz(k), sterowanie.signal,
      () => { this.transport = 'sse'; naGotowe(); }, () => { this.aktywnosc = Date.now(); });
  }

  private async petla(): Promise<void> {
    let proba = 0;
    while (!this.zatrzymany) {
      const sterowanie = new AbortController();
      this.sterowanie = sterowanie;
      this.aktywnosc = Date.now();
      try {
        await this.cykl(sterowanie, () => { proba = 0; this.aktywnosc = Date.now(); });
      } catch (blad) {
        if (blad instanceof BladRdzenia && (blad.kod === 'E_DEVICE_REVOKED' || blad.status === 401)) {
          this.stop();
          this.zdarzenia.wylogowano(blad.kod === 'E_DEVICE_REVOKED'
            ? 'To urządzenie zostało odwołane przez Danaco Official. Zaloguj się ponownie nowym kodem.'
            : 'Rdzeń nie rozpoznaje tego urządzenia. Zaloguj się ponownie nowym kodem.');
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
        if (this.bylaPrzerwa && ladunek['resumed'] !== true) void this.przeladuj();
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
      case 'error':
        if (ladunek['code'] === 'E_RESUME_GAP') { this.ostatniSeq = null; void this.przeladuj(); }
        break;
      default:
        return;
    }
    this.zdarzenia.zmiana();
  }

  // --- rozmowa ---
  private async zapamietaj(id: string | null): Promise<void> {
    if (id) await chrome.storage.local.set({ [KLUCZ_ROZMOWY]: id }).catch(() => undefined);
    else await chrome.storage.local.remove(KLUCZ_ROZMOWY).catch(() => undefined);
  }

  private async wczytajOstatnia(): Promise<void> {
    const id = (await chrome.storage.local.get(KLUCZ_ROZMOWY).catch(() => ({} as Record<string, unknown>)))[KLUCZ_ROZMOWY];
    if (typeof id === 'string' && id) await this.otworz(id).catch(() => undefined);
  }

  private async przeladuj(): Promise<void> {
    if (this.rozmowa.rozmowaId) await this.otworz(this.rozmowa.rozmowaId).catch(() => undefined);
  }

  async otworz(id: string): Promise<void> {
    const historia = await this.klient.historia(id);
    const niewyslane = this.rozmowa.rozmowaId === id ? this.rozmowa.dymki.filter((d) => d.rola === 'user' && (d.stan === 'blad' || d.stan === 'wysylanie')) : [];
    const z = zHistorii(id, historia.items);
    this.rozmowa = { ...z, dymki: [...z.dymki, ...niewyslane] };
    await this.zapamietaj(id);
    this.zdarzenia.zmiana();
  }

  nowa(): void {
    this.rozmowa = pustaRozmowa;
    void this.zapamietaj(null);
    this.zdarzenia.zmiana();
  }

  /** Wysyła wiadomość; `tytul` — tytuł nowej rozmowy (bez bloku danych strony). */
  async wyslij(tekst: string, tytul?: string): Promise<boolean> {
    const czysty = tekst.trim();
    if (!czysty) return false;
    const id = losowyId();
    if (!this.rozmowa.rozmowaId) {
      try {
        const nowa = await this.klient.zalozRozmowe((tytul ?? czysty).slice(0, 60));
        this.rozmowa = { ...this.rozmowa, rozmowaId: nowa.conversationId };
        await this.zapamietaj(nowa.conversationId);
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

  async ponowWiadomosc(id: string): Promise<void> {
    const w = this.skrzynka.find((x) => x.id === id);
    if (!w) return;
    let rozmowaId = w.rozmowaId || this.rozmowa.rozmowaId;
    if (!rozmowaId) {
      try {
        rozmowaId = (await this.klient.zalozRozmowe(w.tekst.slice(0, 60))).conversationId;
        this.rozmowa = { ...this.rozmowa, rozmowaId };
        await this.zapamietaj(rozmowaId);
      } catch (blad) { this.zglos(blad); return; }
    }
    this.rozmowa = { ...this.rozmowa, dymki: this.rozmowa.dymki.map((d) => (d.id === id ? { ...d, stan: 'wysylanie' } : d)) };
    this.zdarzenia.zmiana();
    await this.wyslijJedna(id, w.tekst, rozmowaId);
  }

  private async wyslijSkrzynke(): Promise<void> {
    for (const w of [...this.skrzynka]) {
      if (!(await this.wyslijJedna(w.id, w.tekst, w.rozmowaId || this.rozmowa.rozmowaId || ''))) break;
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
