// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/tests/screens.test.ts
// Responsibility:   Implements screens.test.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Czysta logika ekranów: dostępy (formularz według rodzaju, komunikaty), pamięć, dziennik, kontekst, wiadomości, trasy.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AuditEntry, AutonomyList, ContextSnapshot, MailMessageInfo, MemoryItem } from '@danaco-too/contract';
import { checkMessage, scopeDescription, buildBody } from '../src/ui/screen-credential-store.ts';
import { logCsv, isError, filterItems, activityDescription } from '../src/ui/screen-logs.ts';
import { filterEntries, kindName, entryTitle } from '../src/ui/screen-memory.ts';
import { unread, deadlines, contextSentence } from '../src/ui/screen-context.ts';
import { hasCommandInContent, generationCounter, categoryLevel, executeQueueTask } from '../src/ui/screen-messages.ts';
import { groupFromSubpath, indexByKey } from '../src/ui/screen-settings.ts';
import { newThreadState, syncBubbles, type ThreadContainer, type BubbleNode } from '../src/ui/screen-conversation.ts';
import { CoreError } from '../src/core/client.ts';
import type { Bubble } from '../src/core/conversation.ts';
import { splitHash } from '../src/ui/app.ts';
import { initials } from '../src/ui/html.ts';

test('formularz dostępu: poczta składa secret {password, user?} i wymaga hasła', () => {
  assert.deepEqual(buildBody('mail_app_password', { name: 'dnaharnowicz', password: 'x', user: ' ' }).body, { kind: 'mail_app_password', name: 'dnaharnowicz', secret: { password: 'x' } });
  assert.deepEqual(buildBody('mail_app_password', { name: 'dnaharnowicz', password: '' }).missing, ['hasło']);
  assert.equal(buildBody('mail_app_password', { name: 'a', password: 'x', user: 'konto' }).body?.secret['user'], 'konto');
});

test('formularz dostępu: komputer — port domyślny 22, dokładnie jedno z klucz/hasło', () => {
  const key = buildBody('computer_tunnel', { name: 'biuro', password: '', host: '10.0.0.5', user: 'admin', port: '', authentication: 'key', privateKey: 'KLUCZ' });
  assert.deepEqual(key.body?.secret, { host: '10.0.0.5', user: 'admin', port: 22, privateKey: 'KLUCZ' });
  const password = buildBody('computer_tunnel', { name: 'biuro', password: 'h', host: '10.0.0.5', user: 'admin', port: '2222', authentication: 'password' });
  assert.deepEqual(password.body?.secret, { host: '10.0.0.5', user: 'admin', port: 2222, password: 'h' });
  assert.deepEqual(buildBody('computer_tunnel', { name: '', password: '', host: '', user: '', authentication: 'key', privateKey: '' }).missing, ['nazwa', 'adres', 'użytkownik', 'klucz']);
  assert.ok(buildBody('computer_tunnel', { name: 'x', password: '', host: 'h', user: 'u', port: '70000', authentication: 'key', privateKey: 'k' }).missing.includes('port'));
});

test('formularz dostępu: serwer sudo ma server = nazwa i opcjonalny alias SSH; sesja — samo hasło', () => {
  assert.deepEqual(buildBody('server_sudo', { name: 'danaco-nexus', password: 'p', alias: 'nexus' }).body?.secret, { password: 'p', server: 'danaco-nexus', sshTarget: 'nexus' });
  assert.deepEqual(buildBody('session_password', { name: 'sesja-1', password: 'p' }).body, { kind: 'session_password', name: 'sesja-1', secret: { password: 'p' } });
});

test('komunikaty sprawdzenia dostępu zgodne z tabelą docs/architecture/credential-store.md', () => {
  const k = (mode: string, ok = true, reason?: string) => checkMessage({ id: 'i', ok, mode, reason, checkedAt: 't' });
  assert.equal(k('jmap').text, 'Działa: logowanie do poczty.');
  assert.equal(k('ssh').text, 'Działa: połączenie SSH.');
  assert.equal(k('sudo_nopasswd').text, 'Działa: sudo bez hasła.');
  assert.equal(k('sudo_password').text, 'Działa: hasło sudo jest poprawne.');
  assert.equal(k('stored').text, 'Działa: wartość odczytana poprawnie.');
  assert.equal(k('failed', false, 'auth_failed').text, 'Serwer odrzucił hasło.');
  assert.equal(k('failed', false, 'unreachable').text, 'Brak połączenia z\u00a0serwerem.');
  assert.equal(k('failed', false, 'ssh_failed').text, 'Brak połączenia z\u00a0serwerem.');
  assert.equal(k('failed', false, 'sudo_failed').text, 'Hasło sudo jest nieprawidłowe.');
  assert.equal(k('failed', false, 'timeout').text, 'Serwer nie odpowiedział na czas.');
  assert.equal(k('failed', false, 'auth_failed').ok, false);
});

test('jawny zakres dostępu bez sekretów', () => {
  const base = { id: '1', state: 'active', createdAt: 't' } as const;
  assert.equal(scopeDescription({ ...base, kind: 'mail_app_password', name: 'dnaharnowicz', scope: { mailbox: 'dnaharnowicz' } }), 'dnaharnowicz');
  assert.equal(scopeDescription({ ...base, kind: 'computer_tunnel', name: 'biuro', scope: { host: 'h', user: 'admin', port: 22, auth: 'key' } }), 'admin@h · klucz SSH');
  assert.equal(scopeDescription({ ...base, kind: 'computer_tunnel', name: 'biuro', scope: { host: 'h', user: 'a', port: 2222, auth: 'password' } }), 'a@h:2222 · hasło');
  assert.equal(scopeDescription({ ...base, kind: 'server_sudo', name: 'danaco-nexus', scope: { server: 'danaco-nexus', sshTarget: 'nexus' } }), 'danaco-nexus · nexus');
});

const ENTRIES: AuditEntry[] = [
  { id: 3, ts: '2026-10-14T09:41:00Z', actor: 'device:a', plane: 'command', action: 'memory.delete', level: 'change', result: 'ok', undoable: true },
  { id: 2, ts: '2026-10-14T09:12:00Z', actor: 'device:a', plane: 'command', action: 'chat.message', level: 'change', result: 'error:E_FORBIDDEN', undoable: false },
  { id: 1, ts: '2026-10-13T09:12:00Z', actor: 'system', plane: 'system', action: 'x.nieznana', level: 'read', result: 'ok', undoable: false },
];

test('dziennik: filtry „Do cofnięcia” i „Błędy”, nazwy czynności i eksport CSV', () => {
  assert.deepEqual(filterItems(ENTRIES, 'undo').map((w) => w.id), [3]);
  assert.deepEqual(filterItems(ENTRIES, 'errors').map((w) => w.id), [2]);
  assert.equal(filterItems(ENTRIES, 'all').length, 3);
  assert.equal(isError(ENTRIES[1]!), true);
  assert.equal(activityDescription('memory.delete').description, 'Usunięcie wpisu pamięci');
  assert.equal(activityDescription('x.nieznana').description, 'x.nieznana');
  const csv = logCsv(ENTRIES).split('\n');
  assert.equal(csv[0], 'id,time,actor,action,level,result');
  assert.equal(csv[2], '"2","2026-10-14T09:12:00Z","device:a","chat.message","change","error:E_FORBIDDEN"');
});

test('dziennik: eksport CSV chroni przed wstrzyknięciem formuł (prefiks apostrofu dla = + - @)', () => {
  const entry = (action: string, actor: string): AuditEntry => ({ id: 9, ts: '2026-10-14T09:00:00Z', actor, plane: 'command', action, level: 'change', result: 'ok', undoable: false });
  const line = (w: AuditEntry): string => logCsv([w]).split('\n')[1]!;
  assert.equal(line(entry('=HYPERLINK("http://zly")', 'a')), '"9","2026-10-14T09:00:00Z","a","\'=HYPERLINK(""http://zly"")","change","ok"');
  assert.equal(line(entry('+1', 'a')), '"9","2026-10-14T09:00:00Z","a","\'+1","change","ok"');
  assert.equal(line(entry('-2', 'a')), '"9","2026-10-14T09:00:00Z","a","\'-2","change","ok"');
  assert.equal(line(entry('@cmd', 'a')), '"9","2026-10-14T09:00:00Z","a","\'@cmd","change","ok"');
  // Zwykła wartość bez znaku formuły pozostaje nietknięta.
  assert.equal(line(entry('chat.message', 'device:a')), '"9","2026-10-14T09:00:00Z","device:a","chat.message","change","ok"');
});

test('pamięć: filtr rodzaju, nazwy rodzajów, skrócony tytuł wpisu', () => {
  const w = (kind: MemoryItem['kind'], text: string): MemoryItem => ({ id: text, kind, text, source: 's', confidence: 1, createdAt: 't' });
  const list = [w('short_term', 'a'), w('long_term', 'b'), w('process', 'c')];
  assert.deepEqual(filterEntries(list, 'long_term').map((x) => x.id), ['b']);
  assert.equal(filterEntries(list, 'all').length, 3);
  assert.equal(kindName('short_term'), 'Krótkotrwała');
  assert.equal(kindName('process'), 'Procedury');
  assert.equal(entryTitle('Pierwszy wiersz\ndrugi'), 'Pierwszy wiersz');
  assert.equal(entryTitle('x'.repeat(100)).length, 78);
});

const CONTEXT = {
  generatedAt: '2026-10-14T09:41:00Z',
  calendar: { now: [{ uid: 'a', start: 's', end: 'e', summary: 'Teraz', allDay: false }], next24h: [{ uid: 'b', start: 's2', end: 'e2', summary: 'Później', allDay: false }] },
  unread: { mail: 4, phone: 1, urgentMail: [{ id: 1, from: 'X' }] },
  openDecisions: 2, pendingApprovals: 1,
} as unknown as ContextSnapshot;

test('kontekst: terminy, nieprzeczytane i jedno zdanie podsumowania', () => {
  assert.deepEqual(deadlines(CONTEXT).map((t) => t.summary), ['Teraz', 'Później']);
  assert.deepEqual(unread(CONTEXT), { mail: 4, phone: 1, urgentMail: [{ id: 1, from: 'X' }] });
  assert.equal(contextSentence(CONTEXT, 2, '0.2.0'), 'Serwer działa (wersja 0.2.0). Pracujący agenci: 2. Decyzje do podjęcia: 2. Zadania do zatwierdzenia: 1. Pilne wiadomości: 1.');
  assert.equal(contextSentence({ ...CONTEXT, openDecisions: 0, pendingApprovals: 0, unread: {} } as unknown as ContextSnapshot, 0, ''), 'Serwer działa. Żaden agent nie pracuje.');
});

test('wiadomości: poziom autonomii kategorii (z blokadą) i wykrycie polecenia w treści', () => {
  const autonomy: AutonomyList = { defaultLevel: 1, items: [
    { category: 'work', level: 2, lockedMaxLevel: 2, description: '' }, { category: 'finance', level: 2, lockedMaxLevel: 0, description: '' }] };
  assert.equal(categoryLevel(autonomy, 'work'), 2);
  assert.equal(categoryLevel(autonomy, 'finance'), 0);
  assert.equal(categoryLevel(autonomy, 'other'), 1);
  assert.equal(categoryLevel(null, 'x'), 1);
  const m = (reasons: string[]): MailMessageInfo => ({ id: 1, account: 'a', sender: 's', subject: 't', receivedAt: 't', unread: true, label: 'noise', category: 'c', confidence: 1, reasons });
  assert.equal(hasCommandInContent(m(['wyjście modelu odrzucone: injection_suspected'])), true);
  assert.equal(hasCommandInContent(m(['nadawca znany'])), false);
});

test('trasy hash i inicjały', () => {
  assert.deepEqual(splitHash('#/settings/accesses'), { appScreen: 'settings', subpath: 'accesses' });
  assert.deepEqual(splitHash('#/memory'), { appScreen: 'memory', subpath: '' });
  assert.deepEqual(splitHash('#/unknown'), { appScreen: 'conversation', subpath: '' });
  assert.deepEqual(splitHash(''), { appScreen: 'conversation', subpath: '' });
  assert.equal(groupFromSubpath('accesses'), 'accesses');
  assert.equal(groupFromSubpath('anything'), 'appearance');
  assert.equal(initials('Kancelaria Orzeł i Wspólnicy'), 'KO');
  assert.equal(initials('serwis@example.pl'), 'SE');
});

test('grupa motywów: strzałki z zawijaniem, Home i End, inne klawisze nie ruszają fokusu', () => {
  assert.equal(indexByKey('ArrowRight', 0, 3), 1);
  assert.equal(indexByKey('ArrowDown', 2, 3), 0);
  assert.equal(indexByKey('ArrowLeft', 0, 3), 2);
  assert.equal(indexByKey('ArrowUp', 2, 3), 1);
  assert.equal(indexByKey('Home', 2, 3), 0);
  assert.equal(indexByKey('End', 0, 3), 2);
  assert.equal(indexByKey('Tab', 0, 3), null);
  assert.equal(indexByKey('ArrowRight', 0, 0), null);
});

test('wiadomości: starsza odpowiedź (wyścig filtrów) nie nadpisuje nowszej', async () => {
  const g = generationCounter();
  let result = '';
  async function load(filter: string, delay: number): Promise<void> {
    const mine = g.next();
    await new Promise((r) => setTimeout(r, delay));
    if (!g.current(mine)) return;
    result = filter;
  }
  await Promise.all([load('all', 30), load('urgent', 5)]);
  assert.equal(result, 'urgent');
});

test('wiadomości: przycisk zablokowany do końca żądania, drugie kliknięcie pominięte', async () => {
  const inProgress = new Set<number>();
  const states: boolean[] = [];
  let end!: () => void;
  const task = (): Promise<void> => new Promise((r) => { end = r; });
  const first = executeQueueTask(inProgress, 7, task, () => states.push(inProgress.has(7)));
  assert.equal(inProgress.has(7), true, 'w trakcie żądania zadanie jest zajęte (przyciski disabled + aria-busy)');
  assert.deepEqual(await executeQueueTask(inProgress, 7, async () => { throw new Error('nie wolno'); }, () => undefined), { result: 'skipped' });
  end();
  assert.deepEqual(await first, { result: 'ok' });
  assert.equal(inProgress.has(7), false);
  assert.deepEqual(states, [true, false]);
});

test('wiadomości: E_CONFLICT to odświeżenie listy, a nie błąd; inne błędy są zgłaszane', async () => {
  const inProgress = new Set<number>();
  const conflict = await executeQueueTask(inProgress, 1, async () => { throw new CoreError('E_CONFLICT', 'już rozstrzygnięte', 409); }, () => undefined);
  assert.deepEqual(conflict, { result: 'conflict' });
  const other = await executeQueueTask(inProgress, 1, async () => { throw new CoreError('E_FORBIDDEN', undefined, 403); }, () => undefined);
  assert.equal(other.result, 'error');
  assert.equal(inProgress.size, 0, 'po błędzie przycisk wraca do działania');
});

// Poniższe testy dotyczą tematu: rozmowa: aktualizacja dymka bez przebudowy regionu role=log (mock DOM).

class Node implements BubbleNode {
  parentNode: Stub | null = null;
  html: string;
  text: { textContent: string | null };
  constructor(html: string, text: { textContent: string | null } = { textContent: null }) { this.html = html; this.text = text; }
  replaceWith(next: BubbleNode): void {
    const i = this.parentNode!.children.indexOf(this);
    this.parentNode!.children[i] = next as Node;
    (next as Node).parentNode = this.parentNode;
  }
  querySelector(selector: string): { textContent: string | null } | null {
    return selector === '.app-answer-text' && this.html.includes('app-answer-text') ? this.text : null;
  }
}
class Stub implements ThreadContainer {
  children: Node[] = [];
  attributes: Record<string, string> = {};
  append(...w: BubbleNode[]): void { for (const x of w as Node[]) { x.parentNode = this; this.children.push(x); } }
  replaceChildren(...w: BubbleNode[]): void { this.children = []; this.append(...w); }
  setAttribute(n: string, v: string): void { this.attributes[n] = v; }
}
const create = (html: string): BubbleNode => new Node(html, { textContent: html.match(/app-answer-text[^>]*>([^<]*)</)?.[1] ?? null });
const reply = (text: string, state: Bubble['state']): Bubble => ({ id: 'answer-1-0', role: 'assistant', text, state, time: '10:00' });
const question: Bubble = { id: 'u1', role: 'user', text: 'Cześć', state: 'sent', time: '10:00' };

test('rozmowa: fragment odpowiedzi zmienia tylko tekst ostatniego dymka, pozostałe węzły zostają', () => {
  const wat = new Stub();
  const state = newThreadState();
  syncBubbles(wat, [question], state, create, '<pusty>');
  const questionNode = wat.children[0]!;
  let fresh = syncBubbles(wat, [question, reply('Dzień', 'stream')], state, create, '<pusty>');
  assert.equal(fresh.length, 1, 'nowy dymek dopisany przez append');
  const answerNode = wat.children[1]!;
  assert.equal(wat.attributes['aria-busy'], 'true', 'odpowiedź w toku');
  fresh = syncBubbles(wat, [question, reply('Dzień dobry', 'stream')], state, create, '<pusty>');
  assert.equal(fresh.length, 0);
  assert.equal(wat.children[0], questionNode);
  assert.equal(wat.children[1], answerNode, 'węzeł odpowiedzi ten sam — zmienił się tylko textContent');
  assert.equal(answerNode.text.textContent, 'Dzień dobry');
  // Koniec odpowiedzi: zmiana struktury podmienia wyłącznie ten dymek, a aria-busy jest zdejmowane.
  syncBubbles(wat, [question, reply('Dzień dobry', 'complete')], state, create, '<pusty>');
  assert.equal(wat.attributes['aria-busy'], 'false');
  assert.equal(wat.children[0], questionNode);
  assert.notEqual(wat.children[1], answerNode);
});

test('rozmowa: pusty wątek i zmiana rozmowy przebudowują region, ten sam stan niczego nie rusza', () => {
  const wat = new Stub();
  const state = newThreadState();
  syncBubbles(wat, [], state, create, '<pusty>');
  assert.equal(wat.children.length, 1);
  const emptyNode = wat.children[0];
  syncBubbles(wat, [], state, create, '<pusty>');
  assert.equal(wat.children[0], emptyNode);
  syncBubbles(wat, [question], state, create, '<pusty>');
  assert.equal(wat.children.length, 1);
  assert.notEqual(wat.children[0], emptyNode);
  const node = wat.children[0];
  syncBubbles(wat, [question], state, create, '<pusty>');
  assert.equal(wat.children[0], node);
  syncBubbles(wat, [{ ...question, id: 'other' }], state, create, '<pusty>');
  assert.notEqual(wat.children[0], node, 'inna rozmowa — nowe węzły');
});

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
