// Klient HTTP rdzenia: podpisane żądania (ADR-12), błędy typowane, strumień zdarzeń SSE przez fetch.
import type {
  AutonomyList, AutonomySetting, AuditList, CalendarEventList, ContextSnapshot, ConversationInfo, ConversationList,
  CredentialCheckResult, CredentialCreate, CredentialInfo, CredentialList, DecisionList, DecisionShown, DeviceList,
  DeviceRegistered, Envelope, HealthStatus, JobInfo, MailDraftInfo, MailDraftList, MailList, MemoryDeleted, MemoryItem,
  MemoryList, MemoryUpdate, MemoryWrite, MessageAccepted, MessageList, OrderList, SystemSnapshot, UsageSummary,
} from '@danaco-too/contract';
import { IDENTYFIKATOR_REJESTRACJI, naglowkiPodpisu } from './podpis.ts';
import { ParserSse } from './sse.ts';

export class BladRdzenia extends Error {
  readonly kod: string;
  readonly status: number;
  constructor(kod: string, komunikat: string, status: number) {
    super(komunikat);
    this.name = 'BladRdzenia';
    this.kod = kod;
    this.status = status;
  }
  /** Brak połączenia z rdzeniem (sieć, DNS, przekroczony czas). */
  get offline(): boolean {
    return this.kod === 'E_OFFLINE';
  }
}

const KOMUNIKATY_LOKALNE: Record<string, string> = {
  E_OFFLINE: 'Brak połączenia z rdzeniem.',
  E_UNAUTHORIZED: 'Rdzeń nie rozpoznaje tego urządzenia (podpis odrzucony).',
  E_DEVICE_REVOKED: 'To urządzenie zostało odwołane. Sparuj je ponownie.',
  E_PAIRING_CODE_INVALID: 'Kod jest nieprawidłowy albo został już użyty.',
  E_PAIRING_CODE_EXPIRED: 'Kod wygasł (ważność 10 minut). Poproś o nowy.',
  E_RATE_LIMITED: 'Zbyt wiele prób. Spróbuj ponownie za chwilę.',
  E_FORBIDDEN: 'To działanie jest niedostępne dla przeglądarki albo wymaga potwierdzenia na innym urządzeniu.',
  E_CONFIRMATION_REQUIRED: 'Potwierdź biometrią lub hasłem urządzenia, aby zapisać dostęp.',
  E_CONFLICT: 'Aktywny dostęp o tej nazwie już istnieje. Odwołaj go najpierw.',
  E_CREDENTIAL_KEY_UNAVAILABLE: 'Sejf jest niedostępny na serwerze (brak klucza). Zgłoś administratorowi.',
  E_CREDENTIAL_REVOKED: 'Ten dostęp jest odwołany.',
};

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
  constructor(baza: string = '', fetcher: Fetcher = (a, o) => fetch(a, o), limitCzasuMs: number = 20_000) {
    this.baza = baza;
    this.fetcher = fetcher;
    this.limitCzasuMs = limitCzasuMs;
  }

  ustawTozsamosc(tozsamosc: Tozsamosc2 | null): void {
    this.tozsamosc = tozsamosc;
  }

  private async wykonaj(metoda: string, sciezka: string, cialo: string | undefined, naglowki: Record<string, string>,
    sygnal?: AbortSignal): Promise<Response> {
    const opcje: RequestInit = { method: metoda, headers: naglowki };
    if (cialo !== undefined) opcje.body = cialo;
    opcje.signal = sygnal ?? AbortSignal.timeout(this.limitCzasuMs);
    try {
      return await this.fetcher(this.baza + sciezka, opcje);
    } catch (blad) {
      if (sygnal?.aborted) throw blad;
      throw new BladRdzenia('E_OFFLINE', KOMUNIKATY_LOKALNE['E_OFFLINE']!, 0);
    }
  }

  private async zbudujBlad(odpowiedz: Response): Promise<BladRdzenia> {
    let kod = `HTTP_${odpowiedz.status}`;
    let komunikat = `Rdzeń odpowiedział błędem ${odpowiedz.status}.`;
    try {
      const dane = (await odpowiedz.json()) as { code?: string; message?: string; payload?: { code?: string; message?: string } };
      const ladunek = dane.payload ?? dane;
      if (ladunek.code) kod = ladunek.code;
      if (ladunek.message) komunikat = ladunek.message;
    } catch {
      /* ciało nie jest JSON — zostaje komunikat ogólny */
    }
    if (kod === 'E_UNAUTHORIZED' && odpowiedz.status === 401) komunikat = KOMUNIKATY_LOKALNE['E_UNAUTHORIZED']!;
    else if (['E_CONFIRMATION_REQUIRED', 'E_CONFLICT', 'E_CREDENTIAL_KEY_UNAVAILABLE', 'E_CREDENTIAL_REVOKED'].includes(kod)) komunikat = KOMUNIKATY_LOKALNE[kod]!;
    return new BladRdzenia(kod, komunikat, odpowiedz.status);
  }

  async zdrowie(): Promise<HealthStatus> {
    const odp = await this.wykonaj('GET', '/api/zdrowie', undefined, {});
    if (!odp.ok) throw await this.zbudujBlad(odp);
    return (await odp.json()) as HealthStatus;
  }

  /** Rejestracja kodem jednorazowym; żądanie podpisane rejestrowanym kluczem (dowód posiadania). */
  async zarejestruj(kod: string, nazwa: string, kluczPubliczny: string, prywatny: CryptoKey): Promise<DeviceRegistered> {
    const sciezka = '/api/urzadzenia/rejestracja';
    const cialo = JSON.stringify({ pairingCode: kod, deviceName: nazwa, deviceType: 'browser', publicKey: kluczPubliczny });
    const podpis = await naglowkiPodpisu(prywatny, 'POST', sciezka, cialo, IDENTYFIKATOR_REJESTRACJI);
    const odp = await this.wykonaj('POST', sciezka, cialo, { 'Content-Type': 'application/json', ...podpis });
    if (!odp.ok) throw await this.zbudujBlad(odp);
    return (await odp.json()) as DeviceRegistered;
  }

  private async podpisane(metoda: string, sciezka: string, cialo: string | undefined): Promise<Record<string, string>> {
    if (!this.tozsamosc) throw new BladRdzenia('E_UNAUTHORIZED', KOMUNIKATY_LOKALNE['E_UNAUTHORIZED']!, 401);
    const podpis = await naglowkiPodpisu(this.tozsamosc.prywatny, metoda, sciezka, cialo ?? '', this.tozsamosc.deviceId);
    const naglowki: Record<string, string> = { ...podpis };
    if (cialo !== undefined) naglowki['Content-Type'] = 'application/json';
    return naglowki;
  }

  async zadanie<T>(metoda: string, sciezka: string, cialo?: unknown): Promise<T> {
    const tekst = cialo === undefined ? undefined : JSON.stringify(cialo);
    const odp = await this.wykonaj(metoda, sciezka, tekst, await this.podpisane(metoda, sciezka, tekst));
    if (!odp.ok) throw await this.zbudujBlad(odp);
    return (await odp.json()) as T;
  }

  // --- trasy ---
  stan = () => this.zadanie<SystemSnapshot>('GET', '/api/stan');
  rozmowy = (limit = 50) => this.zadanie<ConversationList>('GET', `/api/rozmowy?limit=${limit}`);
  zalozRozmowe = (tytul?: string) => this.zadanie<ConversationInfo>('POST', '/api/rozmowy', tytul ? { title: tytul } : {});
  historia = (id: string, po = 0, limit = 200) =>
    this.zadanie<MessageList>('GET', `/api/rozmowy/${encodeURIComponent(id)}/wiadomosci?po=${po}&limit=${limit}`);
  wyslij = (id: string, tekst: string, clientId: string) =>
    this.zadanie<MessageAccepted>('POST', `/api/rozmowy/${encodeURIComponent(id)}/wiadomosci`, { text: tekst, clientId });
  decyzje = (stan?: string) => this.zadanie<DecisionList>('GET', `/api/decyzje${stan ? `?stan=${stan}` : ''}`);
  odswiezDecyzje = () => this.zadanie<DecisionList>('POST', '/api/decyzje/odswiez', {});
  pokazWSesji = (id: string) => this.zadanie<DecisionShown>('POST', `/api/decyzje/${encodeURIComponent(id)}/pokaz-w-sesji`, {});
  zlecenia = () => this.zadanie<OrderList>('GET', '/api/zlecenia');
  autonomia = () => this.zadanie<AutonomyList>('GET', '/api/autonomia');
  ustawAutonomie = (kategoria: string, poziom: number) =>
    this.zadanie<AutonomySetting>('PUT', `/api/autonomia/${encodeURIComponent(kategoria)}`, { level: poziom });
  audyt = (limit = 50) => this.zadanie<AuditList>('GET', `/api/audyt?limit=${limit}`);
  cofnij = (idAudytu: number) => this.zadanie<Record<string, unknown>>('POST', `/api/audyt/${idAudytu}/cofnij`, {});
  urzadzenia = () => this.zadanie<DeviceList>('GET', '/api/urzadzenia');

  // pamięć
  pamiecSzukaj = (q: string, limit = 30) => this.zadanie<MemoryList>('GET', `/api/pamiec/szukaj?q=${encodeURIComponent(q)}&limit=${limit}`);
  pamiecPrzeglad = (limit = 50) => this.zadanie<MemoryList>('GET', `/api/pamiec/przeglad?limit=${limit}`);
  pamiecZapisz = (wpis: MemoryWrite) => this.zadanie<MemoryItem>('POST', '/api/pamiec', wpis);
  pamiecZmien = (id: string, zmiana: MemoryUpdate) => this.zadanie<MemoryItem>('PUT', `/api/pamiec/${encodeURIComponent(id)}`, zmiana);
  pamiecUsun = (id: string) => this.zadanie<MemoryDeleted>('DELETE', `/api/pamiec/${encodeURIComponent(id)}`);
  pamiecPotwierdz = (id: string) => this.zadanie<MemoryItem>('POST', `/api/pamiec/${encodeURIComponent(id)}/potwierdz`, {});

  // kontekst, kalendarz, koszt
  kontekst = () => this.zadanie<ContextSnapshot>('GET', '/api/kontekst');
  kalendarz = (limit = 20) => this.zadanie<CalendarEventList>('GET', `/api/kalendarz?limit=${limit}`);
  koszt = (dni = 1) => this.zadanie<UsageSummary>('GET', `/api/koszt?dni=${dni}`);

  // wiadomości (poczta)
  poczta = (etykieta?: string, nieprzeczytane = false, limit = 50) =>
    this.zadanie<MailList>('GET', `/api/poczta?limit=${limit}${etykieta ? `&etykieta=${encodeURIComponent(etykieta)}` : ''}${nieprzeczytane ? '&nieprzeczytane=1' : ''}`);
  odswiezPoczte = () => this.zadanie<JobInfo>('POST', '/api/poczta/odswiez', {});
  szkicePoczty = (limit = 50) => this.zadanie<MailDraftList>('GET', `/api/poczta/szkice?limit=${limit}`);
  szkicOdpowiedzi = (id: number, instrukcja?: string) =>
    this.zadanie<MailDraftInfo>('POST', `/api/poczta/${id}/szkic`, instrukcja ? { instruction: instrukcja } : {});
  zatwierdzZadanie = (id: number) => this.zadanie<JobInfo>('POST', `/api/kolejka/${id}/zatwierdz`, {});
  odrzucZadanie = (id: number) => this.zadanie<JobInfo>('POST', `/api/kolejka/${id}/odrzuc`, {});

  // dostępy (sejf poświadczeń)
  dostepy = () => this.zadanie<CredentialList>('GET', '/api/dostepy');
  dodajDostep = (zadanie: CredentialCreate) => this.zadanie<CredentialInfo>('POST', '/api/dostepy', zadanie);
  odwolajDostep = (id: string) => this.zadanie<CredentialInfo>('DELETE', `/api/dostepy/${encodeURIComponent(id)}`);
  sprawdzDostep = (id: string) => this.zadanie<CredentialCheckResult>('POST', `/api/dostepy/${encodeURIComponent(id)}/sprawdz`, {});

  /** Tożsamość do składania potwierdzeń działań krytycznych (null przed zalogowaniem). */
  tozsamoscDoPotwierdzen(): Tozsamosc2 | null {
    return this.tozsamosc;
  }

  /**
   * Otwiera strumień zdarzeń SSE (GET /api/zdarzenia, podpisane nagłówki) i wywołuje `naZdarzenie` dla każdej koperty.
   * Zwraca, gdy strumień się zakończy; błędy HTTP i sieci jako BladRdzenia.
   */
  async strumien(ostatnieId: number | null, naZdarzenie: (koperta: Envelope) => void, sygnal: AbortSignal,
    naOtwarcie?: () => void, naBajty?: () => void): Promise<void> {
    const sciezka = '/api/zdarzenia';
    const naglowki = await this.podpisane('GET', sciezka, undefined);
    naglowki['Accept'] = 'text/event-stream';
    if (ostatnieId !== null) naglowki['Last-Event-ID'] = String(ostatnieId);
    const odp = await this.wykonaj('GET', sciezka, undefined, naglowki, sygnal);
    if (!odp.ok || !odp.body) throw await this.zbudujBlad(odp);
    naOtwarcie?.();
    const czytnik = odp.body.getReader();
    const dekoder = new TextDecoder();
    const parser = new ParserSse();
    try {
      for (;;) {
        const { done, value } = await czytnik.read();
        if (done) return;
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
      throw new BladRdzenia('E_OFFLINE', KOMUNIKATY_LOKALNE['E_OFFLINE']!, 0);
    }
  }
}
