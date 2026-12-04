// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Czysta logika ekranów: dostępy (formularz wg rodzaju, komunikaty), pamięć, dziennik, kontekst, wiadomości, trasy.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AuditEntry, AutonomyList, ContextSnapshot, MailMessageInfo, MemoryItem } from '@danaco-too/contract';
import { komunikatSprawdzenia, opisZakresu, zbudujCialo } from '../src/ui/screen-credentials.ts';
import { csvDziennika, czyBlad, filtruj, opisCzynnosci } from '../src/ui/screen-logs.ts';
import { filtrujWpisy, nazwaRodzaju, tytulWpisu } from '../src/ui/screen-memory.ts';
import { nieprzeczytane, terminy, zdanieKontekstu } from '../src/ui/screen-context.ts';
import { czyPolecenieWTresci, licznikGeneracji, poziomKategorii, wykonajZadanieKolejki } from '../src/ui/screen-messages.ts';
import { grupaZPodsciezki, indeksPoKlawiszu } from '../src/ui/screen-settings.ts';
import { nowyStanWatku, synchronizujDymki, type KontenerWatku, type WezelDymka } from '../src/ui/screen-conversation.ts';
import { BladRdzenia } from '../src/core/client.ts';
import type { Dymek } from '../src/core/conversation.ts';
import { rozbijHash } from '../src/ui/app.ts';
import { inicjaly } from '../src/ui/html.ts';

test('formularz dostępu: poczta składa secret {password, user?} i wymaga hasła', () => {
  assert.deepEqual(zbudujCialo('mail_app_password', { nazwa: 'dnaharnowicz', haslo: 'x', uzytkownik: ' ' }).cialo, { kind: 'mail_app_password', name: 'dnaharnowicz', secret: { password: 'x' } });
  assert.deepEqual(zbudujCialo('mail_app_password', { nazwa: 'dnaharnowicz', haslo: '' }).brakujace, ['hasło']);
  assert.equal(zbudujCialo('mail_app_password', { nazwa: 'a', haslo: 'x', uzytkownik: 'konto' }).cialo?.secret['user'], 'konto');
});

test('formularz dostępu: komputer — port domyślny 22, dokładnie jedno z klucz/hasło', () => {
  const klucz = zbudujCialo('computer_tunnel', { nazwa: 'biuro', haslo: '', host: '10.0.0.5', uzytkownik: 'admin', port: '', uwierzytelnienie: 'key', kluczPrywatny: 'KLUCZ' });
  assert.deepEqual(klucz.cialo?.secret, { host: '10.0.0.5', user: 'admin', port: 22, privateKey: 'KLUCZ' });
  const haslo = zbudujCialo('computer_tunnel', { nazwa: 'biuro', haslo: 'h', host: '10.0.0.5', uzytkownik: 'admin', port: '2222', uwierzytelnienie: 'password' });
  assert.deepEqual(haslo.cialo?.secret, { host: '10.0.0.5', user: 'admin', port: 2222, password: 'h' });
  assert.deepEqual(zbudujCialo('computer_tunnel', { nazwa: '', haslo: '', host: '', uzytkownik: '', uwierzytelnienie: 'key', kluczPrywatny: '' }).brakujace, ['nazwa', 'adres', 'użytkownik', 'klucz']);
  assert.ok(zbudujCialo('computer_tunnel', { nazwa: 'x', haslo: '', host: 'h', uzytkownik: 'u', port: '70000', uwierzytelnienie: 'key', kluczPrywatny: 'k' }).brakujace.includes('port'));
});

test('formularz dostępu: serwer sudo ma server = nazwa i opcjonalny alias SSH; sesja — samo hasło', () => {
  assert.deepEqual(zbudujCialo('server_sudo', { nazwa: 'danaco-nexus', haslo: 'p', alias: 'nexus' }).cialo?.secret, { password: 'p', server: 'danaco-nexus', sshTarget: 'nexus' });
  assert.deepEqual(zbudujCialo('session_password', { nazwa: 'sesja-1', haslo: 'p' }).cialo, { kind: 'session_password', name: 'sesja-1', secret: { password: 'p' } });
});

test('komunikaty sprawdzenia dostępu zgodne z tabelą docs/architecture/credential-vault.md', () => {
  const k = (mode: string, ok = true, reason?: string) => komunikatSprawdzenia({ id: 'i', ok, mode, reason, checkedAt: 't' });
  assert.equal(k('jmap').tekst, 'Działa: logowanie do poczty.');
  assert.equal(k('ssh').tekst, 'Działa: połączenie SSH.');
  assert.equal(k('sudo_nopasswd').tekst, 'Działa: sudo bez hasła.');
  assert.equal(k('sudo_password').tekst, 'Działa: hasło sudo jest poprawne.');
  assert.equal(k('stored').tekst, 'Działa: wartość odczytana poprawnie.');
  assert.equal(k('failed', false, 'auth_failed').tekst, 'Serwer odrzucił hasło.');
  assert.equal(k('failed', false, 'unreachable').tekst, 'Brak połączenia z\u00a0serwerem.');
  assert.equal(k('failed', false, 'ssh_failed').tekst, 'Brak połączenia z\u00a0serwerem.');
  assert.equal(k('failed', false, 'sudo_failed').tekst, 'Hasło sudo jest nieprawidłowe.');
  assert.equal(k('failed', false, 'timeout').tekst, 'Serwer nie odpowiedział na czas.');
  assert.equal(k('failed', false, 'auth_failed').ok, false);
});

test('jawny zakres dostępu bez sekretów', () => {
  const baza = { id: '1', state: 'active', createdAt: 't' } as const;
  assert.equal(opisZakresu({ ...baza, kind: 'mail_app_password', name: 'dnaharnowicz', scope: { mailbox: 'dnaharnowicz' } }), 'dnaharnowicz');
  assert.equal(opisZakresu({ ...baza, kind: 'computer_tunnel', name: 'biuro', scope: { host: 'h', user: 'admin', port: 22, auth: 'key' } }), 'admin@h · klucz SSH');
  assert.equal(opisZakresu({ ...baza, kind: 'computer_tunnel', name: 'biuro', scope: { host: 'h', user: 'a', port: 2222, auth: 'password' } }), 'a@h:2222 · hasło');
  assert.equal(opisZakresu({ ...baza, kind: 'server_sudo', name: 'danaco-nexus', scope: { server: 'danaco-nexus', sshTarget: 'nexus' } }), 'danaco-nexus · nexus');
});

const WPISY: AuditEntry[] = [
  { id: 3, ts: '2026-10-14T09:41:00Z', actor: 'device:a', plane: 'command', action: 'memory.delete', level: 'change', result: 'ok', undoable: true },
  { id: 2, ts: '2026-10-14T09:12:00Z', actor: 'device:a', plane: 'command', action: 'chat.message', level: 'change', result: 'error:E_FORBIDDEN', undoable: false },
  { id: 1, ts: '2026-10-13T09:12:00Z', actor: 'system', plane: 'system', action: 'x.nieznana', level: 'read', result: 'ok', undoable: false },
];

test('dziennik: filtry „Do cofnięcia” i „Błędy”, nazwy czynności i eksport CSV', () => {
  assert.deepEqual(filtruj(WPISY, 'cofniecie').map((w) => w.id), [3]);
  assert.deepEqual(filtruj(WPISY, 'bledy').map((w) => w.id), [2]);
  assert.equal(filtruj(WPISY, 'wszystko').length, 3);
  assert.equal(czyBlad(WPISY[1]!), true);
  assert.equal(opisCzynnosci('memory.delete').opis, 'Usunięcie wpisu pamięci');
  assert.equal(opisCzynnosci('x.nieznana').opis, 'x.nieznana');
  const csv = csvDziennika(WPISY).split('\n');
  assert.equal(csv[0], 'id,czas,aktor,czynnosc,poziom,wynik');
  assert.equal(csv[2], '"2","2026-10-14T09:12:00Z","device:a","chat.message","change","error:E_FORBIDDEN"');
});

test('dziennik: eksport CSV chroni przed wstrzyknięciem formuł (prefiks apostrofu dla = + - @)', () => {
  const wpis = (action: string, actor: string): AuditEntry => ({ id: 9, ts: '2026-10-14T09:00:00Z', actor, plane: 'command', action, level: 'change', result: 'ok', undoable: false });
  const wiersz = (w: AuditEntry): string => csvDziennika([w]).split('\n')[1]!;
  assert.equal(wiersz(wpis('=HYPERLINK("http://zly")', 'a')), '"9","2026-10-14T09:00:00Z","a","\'=HYPERLINK(""http://zly"")","change","ok"');
  assert.equal(wiersz(wpis('+1', 'a')), '"9","2026-10-14T09:00:00Z","a","\'+1","change","ok"');
  assert.equal(wiersz(wpis('-2', 'a')), '"9","2026-10-14T09:00:00Z","a","\'-2","change","ok"');
  assert.equal(wiersz(wpis('@cmd', 'a')), '"9","2026-10-14T09:00:00Z","a","\'@cmd","change","ok"');
  // Zwykła wartość bez znaku formuły pozostaje nietknięta.
  assert.equal(wiersz(wpis('chat.message', 'device:a')), '"9","2026-10-14T09:00:00Z","device:a","chat.message","change","ok"');
});

test('pamięć: filtr rodzaju, nazwy rodzajów, skrócony tytuł wpisu', () => {
  const w = (kind: MemoryItem['kind'], text: string): MemoryItem => ({ id: text, kind, text, source: 's', confidence: 1, createdAt: 't' });
  const lista = [w('short_term', 'a'), w('long_term', 'b'), w('process', 'c')];
  assert.deepEqual(filtrujWpisy(lista, 'long_term').map((x) => x.id), ['b']);
  assert.equal(filtrujWpisy(lista, 'wszystko').length, 3);
  assert.equal(nazwaRodzaju('short_term'), 'Krótkotrwała');
  assert.equal(nazwaRodzaju('process'), 'Procedury');
  assert.equal(tytulWpisu('Pierwszy wiersz\ndrugi'), 'Pierwszy wiersz');
  assert.equal(tytulWpisu('x'.repeat(100)).length, 78);
});

const KONTEKST = {
  generatedAt: '2026-10-14T09:41:00Z',
  calendar: { now: [{ uid: 'a', start: 's', end: 'e', summary: 'Teraz', allDay: false }], next24h: [{ uid: 'b', start: 's2', end: 'e2', summary: 'Później', allDay: false }] },
  unread: { mail: 4, phone: 1, urgentMail: [{ id: 1, from: 'X' }] },
  openDecisions: 2, pendingApprovals: 1,
} as unknown as ContextSnapshot;

test('kontekst: terminy, nieprzeczytane i jedno zdanie podsumowania', () => {
  assert.deepEqual(terminy(KONTEKST).map((t) => t.summary), ['Teraz', 'Później']);
  assert.deepEqual(nieprzeczytane(KONTEKST), { mail: 4, phone: 1, urgentMail: [{ id: 1, from: 'X' }] });
  assert.equal(zdanieKontekstu(KONTEKST, 2, '0.2.0'), 'Serwer działa (wersja 0.2.0). Pracujący agenci: 2. Decyzje do podjęcia: 2. Zadania do zatwierdzenia: 1. Pilne wiadomości: 1.');
  assert.equal(zdanieKontekstu({ ...KONTEKST, openDecisions: 0, pendingApprovals: 0, unread: {} } as unknown as ContextSnapshot, 0, ''), 'Serwer działa. Żaden agent nie pracuje.');
});

test('wiadomości: poziom autonomii kategorii (z blokadą) i wykrycie polecenia w treści', () => {
  const autonomia: AutonomyList = { defaultLevel: 1, items: [
    { category: 'praca', level: 2, lockedMaxLevel: 2, description: '' }, { category: 'finanse', level: 2, lockedMaxLevel: 0, description: '' }] };
  assert.equal(poziomKategorii(autonomia, 'praca'), 2);
  assert.equal(poziomKategorii(autonomia, 'finanse'), 0);
  assert.equal(poziomKategorii(autonomia, 'inna'), 1);
  assert.equal(poziomKategorii(null, 'x'), 1);
  const m = (reasons: string[]): MailMessageInfo => ({ id: 1, account: 'a', sender: 's', subject: 't', receivedAt: 't', unread: true, label: 'noise', category: 'c', confidence: 1, reasons });
  assert.equal(czyPolecenieWTresci(m(['wyjście modelu odrzucone: injection_suspected'])), true);
  assert.equal(czyPolecenieWTresci(m(['nadawca znany'])), false);
});

test('trasy hash i inicjały', () => {
  assert.deepEqual(rozbijHash('#/ustawienia/dostepy'), { ekran: 'ustawienia', podsciezka: 'dostepy' });
  assert.deepEqual(rozbijHash('#/pamiec'), { ekran: 'pamiec', podsciezka: '' });
  assert.deepEqual(rozbijHash('#/nieznany'), { ekran: 'rozmowa', podsciezka: '' });
  assert.deepEqual(rozbijHash(''), { ekran: 'rozmowa', podsciezka: '' });
  assert.equal(grupaZPodsciezki('dostepy'), 'dostepy');
  assert.equal(grupaZPodsciezki('cokolwiek'), 'wyglad');
  assert.equal(inicjaly('Kancelaria Orzeł i Wspólnicy'), 'KO');
  assert.equal(inicjaly('serwis@example.pl'), 'SE');
});

test('grupa motywów: strzałki z zawijaniem, Home i End, inne klawisze nie ruszają fokusu', () => {
  assert.equal(indeksPoKlawiszu('ArrowRight', 0, 3), 1);
  assert.equal(indeksPoKlawiszu('ArrowDown', 2, 3), 0);
  assert.equal(indeksPoKlawiszu('ArrowLeft', 0, 3), 2);
  assert.equal(indeksPoKlawiszu('ArrowUp', 2, 3), 1);
  assert.equal(indeksPoKlawiszu('Home', 2, 3), 0);
  assert.equal(indeksPoKlawiszu('End', 0, 3), 2);
  assert.equal(indeksPoKlawiszu('Tab', 0, 3), null);
  assert.equal(indeksPoKlawiszu('ArrowRight', 0, 0), null);
});

test('wiadomości: starsza odpowiedź (wyścig filtrów) nie nadpisuje nowszej', async () => {
  const g = licznikGeneracji();
  let wynik = '';
  async function wczytaj(filtr: string, opoznienie: number): Promise<void> {
    const moja = g.nastepna();
    await new Promise((r) => setTimeout(r, opoznienie));
    if (!g.aktualna(moja)) return;
    wynik = filtr;
  }
  await Promise.all([wczytaj('wszystkie', 30), wczytaj('pilne', 5)]);
  assert.equal(wynik, 'pilne');
});

test('wiadomości: przycisk zablokowany do końca żądania, drugie kliknięcie pominięte', async () => {
  const wToku = new Set<number>();
  const stany: boolean[] = [];
  let koniec!: () => void;
  const zadanie = (): Promise<void> => new Promise((r) => { koniec = r; });
  const pierwsze = wykonajZadanieKolejki(wToku, 7, zadanie, () => stany.push(wToku.has(7)));
  assert.equal(wToku.has(7), true, 'w trakcie żądania zadanie jest zajęte (przyciski disabled + aria-busy)');
  assert.deepEqual(await wykonajZadanieKolejki(wToku, 7, async () => { throw new Error('nie wolno'); }, () => undefined), { wynik: 'pominieto' });
  koniec();
  assert.deepEqual(await pierwsze, { wynik: 'ok' });
  assert.equal(wToku.has(7), false);
  assert.deepEqual(stany, [true, false]);
});

test('wiadomości: E_CONFLICT to odświeżenie listy, a nie błąd; inne błędy są zgłaszane', async () => {
  const wToku = new Set<number>();
  const konflikt = await wykonajZadanieKolejki(wToku, 1, async () => { throw new BladRdzenia('E_CONFLICT', 'już rozstrzygnięte', 409); }, () => undefined);
  assert.deepEqual(konflikt, { wynik: 'konflikt' });
  const inny = await wykonajZadanieKolejki(wToku, 1, async () => { throw new BladRdzenia('E_FORBIDDEN', undefined, 403); }, () => undefined);
  assert.equal(inny.wynik, 'blad');
  assert.equal(wToku.size, 0, 'po błędzie przycisk wraca do działania');
});

// --- rozmowa: aktualizacja dymka bez przebudowy regionu role=log (atrapa DOM) ---

class Wezel implements WezelDymka {
  rodzic: Atrapa | null = null;
  html: string;
  tekst: { textContent: string | null };
  constructor(html: string, tekst: { textContent: string | null } = { textContent: null }) { this.html = html; this.tekst = tekst; }
  replaceWith(nowy: WezelDymka): void {
    const i = this.rodzic!.dzieci.indexOf(this);
    this.rodzic!.dzieci[i] = nowy as Wezel;
    (nowy as Wezel).rodzic = this.rodzic;
  }
  querySelector(selektor: string): { textContent: string | null } | null {
    return selektor === '.app-tekst-odpowiedzi' && this.html.includes('app-tekst-odpowiedzi') ? this.tekst : null;
  }
}
class Atrapa implements KontenerWatku {
  dzieci: Wezel[] = [];
  atrybuty: Record<string, string> = {};
  append(...w: WezelDymka[]): void { for (const x of w as Wezel[]) { x.rodzic = this; this.dzieci.push(x); } }
  replaceChildren(...w: WezelDymka[]): void { this.dzieci = []; this.append(...w); }
  setAttribute(n: string, v: string): void { this.atrybuty[n] = v; }
}
const utworz = (html: string): WezelDymka => new Wezel(html, { textContent: html.match(/app-tekst-odpowiedzi[^>]*>([^<]*)</)?.[1] ?? null });
const odp = (tekst: string, stan: Dymek['stan']): Dymek => ({ id: 'odp-1-0', rola: 'assistant', tekst, stan, czas: '10:00' });
const pytanie: Dymek = { id: 'u1', rola: 'user', tekst: 'Cześć', stan: 'wyslano', czas: '10:00' };

test('rozmowa: fragment odpowiedzi zmienia tylko tekst ostatniego dymka, pozostałe węzły zostają', () => {
  const wat = new Atrapa();
  const stan = nowyStanWatku();
  synchronizujDymki(wat, [pytanie], stan, utworz, '<pusty>');
  const wezelPytania = wat.dzieci[0]!;
  let nowe = synchronizujDymki(wat, [pytanie, odp('Dzień', 'strumien')], stan, utworz, '<pusty>');
  assert.equal(nowe.length, 1, 'nowy dymek dopisany przez append');
  const wezelOdpowiedzi = wat.dzieci[1]!;
  assert.equal(wat.atrybuty['aria-busy'], 'true', 'odpowiedź w toku');
  nowe = synchronizujDymki(wat, [pytanie, odp('Dzień dobry', 'strumien')], stan, utworz, '<pusty>');
  assert.equal(nowe.length, 0);
  assert.equal(wat.dzieci[0], wezelPytania);
  assert.equal(wat.dzieci[1], wezelOdpowiedzi, 'węzeł odpowiedzi ten sam — zmienił się tylko textContent');
  assert.equal(wezelOdpowiedzi.tekst.textContent, 'Dzień dobry');
  // koniec odpowiedzi: zmiana struktury podmienia wyłącznie ten dymek, a aria-busy jest zdejmowane
  synchronizujDymki(wat, [pytanie, odp('Dzień dobry', 'complete')], stan, utworz, '<pusty>');
  assert.equal(wat.atrybuty['aria-busy'], 'false');
  assert.equal(wat.dzieci[0], wezelPytania);
  assert.notEqual(wat.dzieci[1], wezelOdpowiedzi);
});

test('rozmowa: pusty wątek i zmiana rozmowy przebudowują region, ten sam stan niczego nie rusza', () => {
  const wat = new Atrapa();
  const stan = nowyStanWatku();
  synchronizujDymki(wat, [], stan, utworz, '<pusty>');
  assert.equal(wat.dzieci.length, 1);
  const pustyWezel = wat.dzieci[0];
  synchronizujDymki(wat, [], stan, utworz, '<pusty>');
  assert.equal(wat.dzieci[0], pustyWezel);
  synchronizujDymki(wat, [pytanie], stan, utworz, '<pusty>');
  assert.equal(wat.dzieci.length, 1);
  assert.notEqual(wat.dzieci[0], pustyWezel);
  const wezel = wat.dzieci[0];
  synchronizujDymki(wat, [pytanie], stan, utworz, '<pusty>');
  assert.equal(wat.dzieci[0], wezel);
  synchronizujDymki(wat, [{ ...pytanie, id: 'inny' }], stan, utworz, '<pusty>');
  assert.notEqual(wat.dzieci[0], wezel, 'inna rozmowa — nowe węzły');
});
