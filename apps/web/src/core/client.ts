// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Klient HTTP rdzenia: podpisane żądania (decyzja „Uwierzytelnienie urządzeń”), błędy typowane, strumień zdarzeń SSE przez fetch.
import type {
  AutonomyList, AutonomySetting, AuditList, CalendarEventList, ContextSnapshot, ConversationInfo, ConversationList,
  CredentialCheckResult, CredentialCreate, CredentialInfo, CredentialList, DecisionList, DecisionShown, DeviceActionResult, DeviceList,
  DeviceRegistered, Envelope, HealthStatus, JobInfo, MailDraftInfo, MailDraftList, MailList, MemoryDeleted, MemoryItem,
  MemoryList, MemoryUpdate, MemoryWrite, MessageAccepted, MessageInfo, MessageList, OrderList, SystemSnapshot, UsageSummary,
} from '@danaco-too/contract';
import { przesuniecieZegara, ustawZNaglowkaDate } from './time.ts';
import { IDENTYFIKATOR_REJESTRACJI, naglowkiPodpisu } from './signature.ts';
import { zbierzHistorie, type StronaHistorii } from './conversation.ts';
import { ParserSse } from './sse.ts';
import { LIMIT_CISZY_MS, LIMIT_GOTOWOSCI_MS } from './ws.ts';
import { komunikatKodu, tytulBledu } from '../text/errors.ts';
import { t, TEKST } from '../text/pl.ts';

/** Błąd rdzenia: `message` to komunikat dla użytkownika (co się stało), `opis` — co zrobić, `szczegoly` — kod i komunikat serwera. */
export class BladRdzenia extends Error {
  readonly kod: string;
  readonly status: number;
  readonly opis: string;
  readonly szczegoly: string;
  constructor(kod: string, komunikatSerwera: string | undefined, status: number) {
    super(tytulBledu(kod, komunikatSerwera));
    this.name = 'BladRdzenia';
    this.kod = kod;
    this.status = status;
    this.opis = komunikatKodu(kod).opis;
    this.szczegoly = komunikatSerwera && komunikatSerwera !== this.message ? `${kod}: ${komunikatSerwera}` : t(TEKST.ogolne.kodBledu, { kod });
  }
  /** Brak połączenia z rdzeniem (sieć, DNS, przekroczony czas). */
  get offline(): boolean {
    return this.kod === 'E_OFFLINE';
  }
  /** Rdzeń odwołał to urządzenie (E_DEVICE_REVOKED / WS 4403) — jedyny powód, dla którego klient kasuje tożsamość. */
  get odwolane(): boolean {
    return this.kod === 'E_DEVICE_REVOKED';
  }
  /** Rdzeń nie przyjął podpisu (401): zły znacznik czasu, nonce albo klucz. Tożsamości NIE kasujemy. */
  get nieautoryzowane(): boolean {
    return this.status === 401 || this.kod === 'E_UNAUTHORIZED';
  }
}

/**
 * Błąd rdzenia odpowiadający zamknięciu kanału WebSocket kodem uwierzytelnienia albo null, gdy to zwykłe rozłączenie:
 * 4403 (urządzenie odwołane) zawsze; 4401 tylko przed gotowością strumienia — po gotowości oznacza np. brak odpowiedzi na
 * okresowe wyzwanie (uśpienie komputera), więc traktujemy je jak zwykłe rozłączenie i łączymy się ponownie.
 */
export function bladAutoryzacjiKanalu(blad: { kod: number; przedGotowoscia: boolean }): BladRdzenia | null {
  if (blad.kod === 4403) return new BladRdzenia('E_DEVICE_REVOKED', undefined, 403);
  if (blad.kod === 4401 && blad.przedGotowoscia) return new BladRdzenia('E_UNAUTHORIZED', undefined, 401);
  return null;
}

/** Jak klient reaguje na błąd połączenia: kasuje tożsamość tylko po odwołaniu urządzenia. */
export type ReakcjaNaBlad = 'odwolane' | 'odmowa-podpisu' | 'inny';

export function reakcjaNaBlad(blad: unknown): ReakcjaNaBlad {
  if (!(blad instanceof BladRdzenia)) return 'inny';
  if (blad.odwolane) return 'odwolane';
  if (blad.nieautoryzowane) return 'odmowa-podpisu';
  return 'inny';
}

/**
 * Licznik kolejnych odmów podpisu (401 / 4401 przed gotowością). Odmowa, po której zegar urządzenia został skorygowany
 * z nagłówka Date, jest wyjaśniona przesunięciem i zeruje licznik; dopiero seria odmów przy poprawnym zegarze oznacza
 * problem z kluczem — wtedy (co `prog` odmów) zwraca true: pora zaproponować ponowne parowanie. Tożsamości nie kasuje.
 */
export class LicznikOdmowPodpisu {
  private odmowy = 0;
  private readonly prog: number;
  constructor(prog: number = 3) {
    this.prog = prog;
  }
  /** Połączenie doszło do gotowości — odmowy ustają. */
  reset(): void {
    this.odmowy = 0;
  }
  odmowa(zegarSkorygowany: boolean): boolean {
    this.odmowy = zegarSkorygowany ? 0 : this.odmowy + 1;
    return this.odmowy > 0 && this.odmowy % this.prog === 0;
  }
}

/** Pomiar czasu odpowiedzi dłuższy niż to nie nadaje się do korekty zegara z nagłówka Date. */
const MAKS_RTT_KOREKTY_MS = 5_000;

export type Fetcher = (adres: string, opcje?: RequestInit) => Promise<Response>;

export interface Tozsamosc2 {
  deviceId: string;
  prywatny: CryptoKey;
}

export class KlientRdzenia {
  private tozsamosc: Tozsamosc2 | null = null;
  private readonly baza: string;
  private readonly fetcher: Fetcher;
  private readonly limitCzasuMs: number;
  private readonly limitGotowosciMs: number;
  private readonly limitCiszyMs: number;
  constructor(baza: string = '', fetcher: Fetcher = (a, o) => fetch(a, o), limitCzasuMs: number = 20_000,
    limity: { gotowoscMs?: number; ciszaMs?: number } = {}) {
    this.baza = baza;
    this.fetcher = fetcher;
    this.limitCzasuMs = limitCzasuMs;
    this.limitGotowosciMs = limity.gotowoscMs ?? LIMIT_GOTOWOSCI_MS;
    this.limitCiszyMs = limity.ciszaMs ?? LIMIT_CISZY_MS;
  }

  ustawTozsamosc(tozsamosc: Tozsamosc2 | null): void {
    this.tozsamosc = tozsamosc;
  }

  private async wykonaj(metoda: string, sciezka: string, cialo: string | undefined, naglowki: Record<string, string>,
    sygnal?: AbortSignal): Promise<Response> {
    const opcje: RequestInit = { method: metoda, headers: naglowki };
    if (cialo !== undefined) opcje.body = cialo;
    opcje.signal = sygnal ?? AbortSignal.timeout(this.limitCzasuMs);
    const wyslano = Date.now();
    let odpowiedz: Response;
    try {
      odpowiedz = await this.fetcher(this.baza + sciezka, opcje);
    } catch (blad) {
      if (sygnal?.aborted) throw blad;
      throw new BladRdzenia('E_OFFLINE', undefined, 0);
    }
    // Korekta zegara z nagłówka Date każdej odpowiedzi (także 401): kolejny podpis dostaje poprawiony znacznik czasu.
    const odebrano = Date.now();
    if (odebrano - wyslano < MAKS_RTT_KOREKTY_MS) {
      try { ustawZNaglowkaDate(odpowiedz.headers?.get('date') ?? null, wyslano, odebrano); } catch { /* atrapy bez nagłówków */ }
    }
    return odpowiedz;
  }

  /**
   * Wysyła podpisane żądanie. Gdy rdzeń odpowie 401, a z jego nagłówka Date wynika inna korekta zegara niż użyta w podpisie,
   * ponawia je raz z poprawionym znacznikiem czasu (okno znacznika rdzenia to ±120 s).
   */
  private async wykonajPodpisane(metoda: string, sciezka: string, cialo: string | undefined,
    naglowki: () => Promise<Record<string, string>>): Promise<Response> {
    const przed = przesuniecieZegara();
    const odp = await this.wykonaj(metoda, sciezka, cialo, await naglowki());
    if (odp.status === 401 && przesuniecieZegara() !== przed) {
      return this.wykonaj(metoda, sciezka, cialo, await naglowki());
    }
    return odp;
  }

  private async zbudujBlad(odpowiedz: Response): Promise<BladRdzenia> {
    let kod = `HTTP_${odpowiedz.status}`;
    let komunikat: string | undefined;
    try {
      const dane = (await odpowiedz.json()) as { code?: string; message?: string; payload?: { code?: string; message?: string } };
      const ladunek = dane.payload ?? dane;
      if (ladunek.code) kod = ladunek.code;
      if (ladunek.message) komunikat = ladunek.message;
    } catch {
      /* ciało nie jest JSON — zostaje komunikat ogólny */
    }
    return new BladRdzenia(kod, komunikat, odpowiedz.status);
  }

  async zdrowie(): Promise<HealthStatus> {
    const odp = await this.wykonaj('GET', '/api/health', undefined, {});
    if (!odp.ok) throw await this.zbudujBlad(odp);
    return (await odp.json()) as HealthStatus;
  }

  /** Rejestracja kodem jednorazowym; żądanie podpisane rejestrowanym kluczem (dowód posiadania). */
  async zarejestruj(kod: string, nazwa: string, kluczPubliczny: string, prywatny: CryptoKey): Promise<DeviceRegistered> {
    const sciezka = '/api/devices/registration';
    const cialo = JSON.stringify({ pairingCode: kod, deviceName: nazwa, deviceType: 'browser', publicKey: kluczPubliczny });
    const odp = await this.wykonajPodpisane('POST', sciezka, cialo, async () =>
      ({ 'Content-Type': 'application/json', ...(await naglowkiPodpisu(prywatny, 'POST', sciezka, cialo, IDENTYFIKATOR_REJESTRACJI)) }));
    if (!odp.ok) throw await this.zbudujBlad(odp);
    return (await odp.json()) as DeviceRegistered;
  }

  private async podpisane(metoda: string, sciezka: string, cialo: string | undefined): Promise<Record<string, string>> {
    if (!this.tozsamosc) throw new BladRdzenia('E_UNAUTHORIZED', undefined, 401);
    const podpis = await naglowkiPodpisu(this.tozsamosc.prywatny, metoda, sciezka, cialo ?? '', this.tozsamosc.deviceId);
    const naglowki: Record<string, string> = { ...podpis };
    if (cialo !== undefined) naglowki['Content-Type'] = 'application/json';
    return naglowki;
  }

  async zadanie<T>(metoda: string, sciezka: string, cialo?: unknown): Promise<T> {
    const tekst = cialo === undefined ? undefined : JSON.stringify(cialo);
    const odp = await this.wykonajPodpisane(metoda, sciezka, tekst, () => this.podpisane(metoda, sciezka, tekst));
    if (!odp.ok) throw await this.zbudujBlad(odp);
    return (await odp.json()) as T;
  }

  // --- trasy ---
  stan = () => this.zadanie<SystemSnapshot>('GET', '/api/status');
  rozmowy = (limit = 50) => this.zadanie<ConversationList>('GET', `/api/conversations?limit=${limit}`);
  zalozRozmowe = (tytul?: string) => this.zadanie<ConversationInfo>('POST', '/api/conversations', tytul ? { title: tytul } : {});
  historia = (id: string, po = 0, limit = 200) =>
    this.zadanie<MessageList>('GET', `/api/conversations/${encodeURIComponent(id)}/messages?after=${po}&limit=${limit}`);
  /** Cała rozmowa: kolejne strony (po = seq ostatniej wiadomości), dopóki hasMore; w wyniku koniec rozmowy (do 2000 wiadomości). */
  historiaPelna = (id: string, maks?: number): Promise<StronaHistorii<MessageInfo>> =>
    zbierzHistorie<MessageInfo>((po) => this.historia(id, po), maks);
  wyslij = (id: string, tekst: string, clientId: string) =>
    this.zadanie<MessageAccepted>('POST', `/api/conversations/${encodeURIComponent(id)}/messages`, { text: tekst, clientId });
  decyzje = (stan?: string) => this.zadanie<DecisionList>('GET', `/api/decisions${stan ? `?status=${stan}` : ''}`);
  odswiezDecyzje = () => this.zadanie<DecisionList>('POST', '/api/decisions/refresh', {});
  pokazWSesji = (id: string) => this.zadanie<DecisionShown>('POST', `/api/decisions/${encodeURIComponent(id)}/show-in-session`, {});
  zlecenia = () => this.zadanie<OrderList>('GET', '/api/work-orders');
  autonomia = () => this.zadanie<AutonomyList>('GET', '/api/autonomy');
  ustawAutonomie = (kategoria: string, poziom: number) =>
    this.zadanie<AutonomySetting>('PUT', `/api/autonomy/${encodeURIComponent(kategoria)}`, { level: poziom });
  audyt = (limit = 50) => this.zadanie<AuditList>('GET', `/api/audit?limit=${limit}`);
  cofnij = (idAudytu: number) => this.zadanie<Record<string, unknown>>('POST', `/api/audit/${idAudytu}/undo`, {});
  urzadzenia = () => this.zadanie<DeviceList>('GET', '/api/devices');
  /** Odesłanie wyniku narzędzia urządzenia (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”) trasą HTTP — dla klientów na kanale SSE (rozszerzenie). Podpisane jak każde żądanie. */
  wyslijWynikDzialania = (wynik: DeviceActionResult) =>
    this.zadanie<Record<string, never>>('POST', '/api/devices/action-result', wynik);

  // pamięć
  pamiecSzukaj = (q: string, limit = 30) => this.zadanie<MemoryList>('GET', `/api/memory/search?q=${encodeURIComponent(q)}&limit=${limit}`);
  pamiecPrzeglad = (limit = 50) => this.zadanie<MemoryList>('GET', `/api/memory/review?limit=${limit}`);
  pamiecZapisz = (wpis: MemoryWrite) => this.zadanie<MemoryItem>('POST', '/api/memory', wpis);
  pamiecZmien = (id: string, zmiana: MemoryUpdate) => this.zadanie<MemoryItem>('PUT', `/api/memory/${encodeURIComponent(id)}`, zmiana);
  pamiecUsun = (id: string) => this.zadanie<MemoryDeleted>('DELETE', `/api/memory/${encodeURIComponent(id)}`);
  pamiecPotwierdz = (id: string) => this.zadanie<MemoryItem>('POST', `/api/memory/${encodeURIComponent(id)}/confirm`, {});

  // kontekst, kalendarz, koszt
  kontekst = () => this.zadanie<ContextSnapshot>('GET', '/api/context');
  kalendarz = (limit = 20) => this.zadanie<CalendarEventList>('GET', `/api/calendar?limit=${limit}`);
  koszt = (dni = 1) => this.zadanie<UsageSummary>('GET', `/api/cost?days=${dni}`);

  // wiadomości (poczta)
  poczta = (etykieta?: string, nieprzeczytane = false, limit = 50) =>
    this.zadanie<MailList>('GET', `/api/mail?limit=${limit}${etykieta ? `&label=${encodeURIComponent(etykieta)}` : ''}${nieprzeczytane ? '&unread=1' : ''}`);
  odswiezPoczte = () => this.zadanie<JobInfo>('POST', '/api/mail/refresh', {});
  szkicePoczty = (limit = 50) => this.zadanie<MailDraftList>('GET', `/api/mail/drafts?limit=${limit}`);
  szkicOdpowiedzi = (id: number, instrukcja?: string) =>
    this.zadanie<MailDraftInfo>('POST', `/api/mail/${id}/draft`, instrukcja ? { instruction: instrukcja } : {});
  zatwierdzZadanie = (id: number) => this.zadanie<JobInfo>('POST', `/api/queue/${id}/approve`, {});
  odrzucZadanie = (id: number) => this.zadanie<JobInfo>('POST', `/api/queue/${id}/reject`, {});

  // dostępy (sejf poświadczeń)
  dostepy = () => this.zadanie<CredentialList>('GET', '/api/credentials');
  dodajDostep = (zadanie: CredentialCreate) => this.zadanie<CredentialInfo>('POST', '/api/credentials', zadanie);
  odwolajDostep = (id: string) => this.zadanie<CredentialInfo>('DELETE', `/api/credentials/${encodeURIComponent(id)}`);
  sprawdzDostep = (id: string) => this.zadanie<CredentialCheckResult>('POST', `/api/credentials/${encodeURIComponent(id)}/verify`, {});

  /** Tożsamość do składania potwierdzeń działań krytycznych (null przed zalogowaniem). */
  tozsamoscDoPotwierdzen(): Tozsamosc2 | null {
    return this.tozsamosc;
  }

  /**
   * Otwiera strumień zdarzeń SSE (GET /api/events, podpisane nagłówki) i wywołuje `naZdarzenie` dla każdej koperty.
   * Zwraca, gdy strumień się zakończy; błędy HTTP i sieci jako BladRdzenia. Nagłówki muszą dojść w ciągu 15 s, a w otwartym
   * strumieniu każda cisza dłuższa niż 35 s (rdzeń wysyła heartbeat) kończy się E_OFFLINE — wywołujący łączy się ponownie.
   */
  async strumien(ostatnieId: number | null, naZdarzenie: (koperta: Envelope) => void, sygnal: AbortSignal,
    naOtwarcie?: () => void, naBajty?: () => void): Promise<void> {
    if (sygnal.aborted) return;
    const sciezka = '/api/events';
    const przed = przesuniecieZegara();
    let naglowki = await this.podpisane('GET', sciezka, undefined);
    naglowki['Accept'] = 'text/event-stream';
    if (ostatnieId !== null) naglowki['Last-Event-ID'] = String(ostatnieId);

    const wewnetrzny = new AbortController();
    const przerwij = (): void => wewnetrzny.abort();
    sygnal.addEventListener('abort', przerwij, { once: true });
    // Okno wyścigu: sygnał mógł zostać przerwany między sprawdzeniem na wejściu a podpięciem słuchacza — zdarzenie „abort”
    // wtedy już nie nadejdzie, więc sprawdzamy ponownie i kończymy, zanim ruszy żądanie.
    if (sygnal.aborted) { sygnal.removeEventListener('abort', przerwij); return; }
    let uplynal = false;
    let zegar: ReturnType<typeof setTimeout> | undefined;
    const uzbroj = (ms: number): void => {
      if (zegar !== undefined) clearTimeout(zegar);
      zegar = setTimeout(() => { uplynal = true; wewnetrzny.abort(); }, ms);
    };
    try {
      uzbroj(this.limitGotowosciMs);
      let odp: Response;
      try {
        odp = await this.wykonaj('GET', sciezka, undefined, naglowki, wewnetrzny.signal);
        if (odp.status === 401 && przesuniecieZegara() !== przed) {
          // Zegar urządzenia różnił się od zegara rdzenia: jeden powtórzony podpis ze skorygowanym znacznikiem czasu.
          naglowki = { ...(await this.podpisane('GET', sciezka, undefined)), Accept: 'text/event-stream' };
          if (ostatnieId !== null) naglowki['Last-Event-ID'] = String(ostatnieId);
          odp = await this.wykonaj('GET', sciezka, undefined, naglowki, wewnetrzny.signal);
        }
      } catch (blad) {
        if (uplynal && !sygnal.aborted) throw new BladRdzenia('E_OFFLINE', undefined, 0);
        throw blad;
      }
      if (!odp.ok || !odp.body) throw await this.zbudujBlad(odp);
      uzbroj(this.limitCiszyMs);
      naOtwarcie?.();
      const czytnik = odp.body.getReader();
      const dekoder = new TextDecoder();
      const parser = new ParserSse();
      try {
        for (;;) {
          const { done, value } = await czytnik.read();
          if (done) return;
          uzbroj(this.limitCiszyMs);
          naBajty?.();
          for (const z of parser.wczytaj(dekoder.decode(value, { stream: true }))) {
            try {
              naZdarzenie(JSON.parse(z.dane) as Envelope);
            } catch {
              /* uszkodzona ramka — pomijamy, strumień trwa */
            }
          }
        }
      } catch (blad) {
        if (sygnal.aborted) return;
        throw new BladRdzenia('E_OFFLINE', undefined, 0);
      }
    } finally {
      if (zegar !== undefined) clearTimeout(zegar);
      sygnal.removeEventListener('abort', przerwij);
      wewnetrzny.abort();
    }
  }
}
