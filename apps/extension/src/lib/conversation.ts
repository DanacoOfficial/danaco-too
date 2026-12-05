// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/lib/conversation.ts
// Responsibility:   Implements conversation.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Sterownik rozmowy panelu: ten sam kanał i te same trasy co klient webowy — WebSocket /ws jako główny (wyzwanie
// auth.challenge podpisane kluczem urządzenia, wznowienie lastEventId), SSE GET /api/events jako zapas,
// POST /api/conversations i /api/conversations/{id}/messages do wysyłki. Reduktory dymków z apps/web/src/core/conversation.ts.
import type { ChatChunk, ChatEnd, DeviceAction, DeviceActionResult, Envelope } from '@danaco-too/contract';
import { executeAction, type AdapterBrowser } from './executor.ts';
import { SignatureRefusalCounter, channelAuthorizationError, errorReaction } from '../../../web/src/core/client.ts';
import { clockOffset } from '../../../web/src/core/time.ts';
import { randomId } from '../../../web/src/core/encoding.ts';
import {
  shortTime, addUserMessage, retryDelayMs, markSent, emptyConversation, fromHistory, finishAnswer,
  applyFragment, type ConversationState,
} from '../../../web/src/core/conversation.ts';
import { WsChannelError, startWsChannel, type SocketFactory } from '../../../web/src/core/ws.ts';
import { CoreError, type CoreClient, type Identity } from './session.ts';
import { TEXT } from '../../../web/src/text/pl.ts';
import { wsChannelAddress } from './environment.ts';

export type ConnectionState = 'connecting' | 'ok' | 'offline';
export type Transport = 'ws' | 'sse' | null;

const CONVERSATION_KEY = 'too-conversation';
const IDLE_WINDOW_MS = 35_000;
const WS_PAUSE_MS = 60_000;

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

export interface ControllerEvents {
  change: () => void;
  error: (text: string) => void;
  /** Rdzeń odwołał urządzenie (E_DEVICE_REVOKED / WS 4403) — panel wraca do logowania. Odmowa podpisu (401) tego nie wywołuje. */
  loggedOut: (reason: string) => void;
  /** Zdarzenie oznacza koniec odpowiedzi asystenta (chat.end) i niesie tekst ostatniego dymka asystenta oraz powód zakończenia. */
  answerEnd?: (text: string, reason: string) => void;
}

/**
 * Wykonawca narzędzi urządzeń target=browser (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”): adapter wykonuje działanie w aktywnej karcie, `send` odsyła
 * device.action.result do rdzenia. Przekazywany opcjonalnie — bez niego sterownik ignoruje koperty device.action.
 */
export interface ActionExecutor {
  adapter: AdapterBrowser;
  send: (result: DeviceActionResult) => Promise<void>;
}

export class ConversationController {
  conversation: ConversationState = emptyConversation;
  connection: ConnectionState = 'connecting';
  transport: Transport = null;
  sending = false;

  private stopped = false;
  private control: AbortController | null = null;
  private lastSeq: number | null = null;
  private lastActivity = Date.now();
  private wsSince = 0;
  private inCycle = false;
  private hadInterruption = false;
  private clock: ReturnType<typeof setInterval> | null = null;
  private outbox: { id: string; text: string; conversationId: string }[] = [];
  /** Rośnie przy każdej zmianie tożsamości rozmowy z inicjatywy użytkownika (założenie, nowa, otwarcie). Wczytanie ostatniej
   *  rozmowy ze startu stosuje wynik tylko, gdy token się nie zmienił — inaczej nadpisałoby świeżo założoną/otwartą rozmowę. */
  private conversationToken = 0;
  /** Trwające zakładanie rozmowy — dwa szybkie „wyślij” przy pustej rozmowie dzielą jedno zalozRozmowe (bez dubla). */
  private creating: Promise<string> | null = null;
  /** Trwa opróżnianie skrzynki — drugie stream.ready w trakcie nie zaczyna równoległego przebiegu (inaczej osierocony wpis zakłada dwie rozmowy). */
  private outboxSend = false;

  private readonly client: CoreClient;
  private readonly identity: Identity;
  private readonly events: ControllerEvents;
  private readonly wsFactory: SocketFactory | undefined;
  private readonly executor: ActionExecutor | undefined;

  constructor(client: CoreClient, identity: Identity, events: ControllerEvents, wsFactory?: SocketFactory, executor?: ActionExecutor) {
    this.client = client;
    this.identity = identity;
    this.events = events;
    this.wsFactory = wsFactory;
    this.executor = executor;
  }

  start(): void {
    this.stopped = false;
    void this.loadLast();
    void this.loop();
    this.clock = setInterval(() => {
      // Niezależnie od stanu „ok”: połączenie, które utknęło przed gotowością, też jest zrywane (poza oczekiwaniem na ponowienie).
      if (this.inCycle && Date.now() - this.lastActivity > IDLE_WINDOW_MS) this.control?.abort();
    }, 10_000);
  }

  stop(): void {
    this.stopped = true;
    this.control?.abort();
    if (this.clock) clearInterval(this.clock);
    this.clock = null;
  }

  retry(): void {
    this.control?.abort();
  }

  private setConnection(state: ConnectionState): void {
    if (this.connection === state) return;
    if (state === 'offline') { this.hadInterruption = true; this.transport = null; }
    this.connection = state;
    this.events.change();
  }

  private async cycle(control: AbortController, onReady: () => void): Promise<void> {
    if (typeof WebSocket !== 'undefined' && Date.now() >= this.wsSince) {
      try {
        await startWsChannel(
          {
            address: wsChannelAddress(), deviceId: this.identity.deviceId!, privateKey: this.identity.keys.privateKey,
            lastId: this.lastSeq, factory: this.wsFactory, onActivity: () => { this.lastActivity = Date.now(); },
          },
          (k) => this.handle(k), control.signal, () => { this.transport = 'ws'; onReady(); },
        );
        return;
      } catch (error) {
        if (!(error instanceof WsChannelError)) return;
        const authorization = channelAuthorizationError(error);
        if (authorization) throw authorization; // Kod 4403 oznacza odwołanie, a kod 4401 przed gotowością oznacza odmowę podpisu (po gotowości jest to zwykłe rozłączenie).
        if (!error.beforeReady) return;
        this.wsSince = Date.now() + WS_PAUSE_MS; // WebSocket jest niedostępny (na przykład proxy bez /ws), więc klient używa zapasowego SSE.
      }
    }
    if (control.signal.aborted) return;
    await this.client.stream(this.lastSeq, (k) => this.handle(k), control.signal,
      () => { this.transport = 'sse'; onReady(); }, () => { this.lastActivity = Date.now(); });
  }

  private async loop(): Promise<void> {
    let attempt = 0;
    const refusals = new SignatureRefusalCounter();
    while (!this.stopped) {
      const control = new AbortController();
      this.control = control;
      this.lastActivity = Date.now();
      const offsetAtStart = clockOffset();
      this.inCycle = true;
      try {
        await this.cycle(control, () => { attempt = 0; refusals.reset(); this.lastActivity = Date.now(); });
      } catch (error) {
        const reaction = errorReaction(error);
        if (reaction === 'revoked') {
          this.stop();
          this.events.loggedOut('To urządzenie zostało odwołane przez Danaco Official. Zaloguj się ponownie nowym kodem.');
          return;
        }
        if (reaction === 'denial-signature') {
          // 401 / 4401 nie wylogowuje: najczęściej to zegar urządzenia (klient poprawia go z nagłówka Date) albo uśpienie
          // komputera. Ponawiamy z opóźnieniem; seria odmów przy skorygowanym zegarze kończy się tylko propozycją ponownego parowania.
          if (refusals.refusal(clockOffset() !== offsetAtStart)) this.events.error(TEXT.pairing.proposeRepairing);
        }
      } finally {
        this.inCycle = false;
      }
      if (this.stopped) return;
      this.setConnection('offline');
      await wait(retryDelayMs(attempt++), control.signal.aborted ? new AbortController().signal : control.signal);
    }
  }

  private handle(envelope: Envelope): void {
    this.lastActivity = Date.now();
    if (typeof envelope.seq === 'number') this.lastSeq = Math.max(this.lastSeq ?? 0, envelope.seq);
    const payload = envelope.payload as Record<string, unknown>;
    switch (envelope.type) {
      case 'stream.ready':
        this.setConnection('ok');
        if (this.conversation.conversationId) {
          if (this.hadInterruption && payload['resumed'] !== true) void this.reload();
        } else {
          void this.loadLast(); // Start offline nie zdążył wczytać ostatniej rozmowy — ponów po gotowości kanału.
        }
        this.hadInterruption = false;
        void this.sendInbox();
        break;
      case 'chat.chunk': {
        const c = payload as unknown as ChatChunk;
        this.conversation = applyFragment(this.conversation, c.conversationId, c.index, c.text, shortTime(envelope.timestamp));
        break;
      }
      case 'chat.end': {
        const k = payload as unknown as ChatEnd;
        this.conversation = finishAnswer(this.conversation, k.conversationId, k.reason, shortTime(envelope.timestamp));
        if (k.conversationId === this.conversation.conversationId) {
          const answer = [...this.conversation.bubbles].reverse().find((d) => d.role === 'assistant');
          this.events.answerEnd?.(answer?.text ?? '', k.reason);
        }
        break;
      }
      case 'device.action':
        // Narzędzie modelu target=browser: koperta dociera wyłącznie kanałem uwierzytelnionym podpisem urządzenia, a rdzeń
        // wysyła ją tylko w turze Danaco Official (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkty „Wykonanie narzędzi” i „Jedyne zabezpieczenie, które zostaje”). Wykonujemy i odsyłamy wynik; stan rozmowy się nie zmienia.
        void this.executeAction(payload as unknown as DeviceAction);
        return;
      case 'error':
        if (payload['code'] === 'E_RESUME_GAP') { this.lastSeq = null; void this.reload(); }
        break;
      default:
        return;
    }
    this.events.change();
  }

  /** Wykonuje kopertę device.action wykonawcą przeglądarki i odsyła device.action.result. Błędy narzędzia mieszczą się w wyniku (ok=false). */
  private async executeAction(action: DeviceAction): Promise<void> {
    const exec = this.executor;
    if (!exec || !action?.actionId) return; // Bez wykonawcy ignorujemy (na przykład panel bez uprawnień); brak actionId = koperta nie do nas.
    const result = await executeAction(action, exec.adapter);
    try {
      await exec.send(result);
    } catch (error) {
      this.reportError(error);
    }
  }

  // Ta sekcja dotyczy tematu: rozmowa.
  private async remember(id: string | null): Promise<void> {
    if (id) await chrome.storage.local.set({ [CONVERSATION_KEY]: id }).catch(() => undefined);
    else await chrome.storage.local.remove(CONVERSATION_KEY).catch(() => undefined);
  }

  private async loadLast(): Promise<void> {
    const token = this.conversationToken;
    const id = (await chrome.storage.local.get(CONVERSATION_KEY).catch(() => ({} as Record<string, unknown>)))[CONVERSATION_KEY];
    if (typeof id !== 'string' || !id) return;
    let historyItems: Awaited<ReturnType<CoreClient['fullHistory']>>;
    try {
      historyItems = await this.client.fullHistory(id);
    } catch {
      return; // Brak sieci na starcie — ponowimy po stream.ready, dopóki rozmowaId jest null.
    }
    // Nie nadpisuj, jeśli w międzyczasie użytkownik założył/otworzył rozmowę (token) albo rozmowa już ma identyfikator.
    if (this.conversationToken !== token || this.conversation.conversationId) return;
    this.conversation = fromHistory(id, historyItems.items);
    this.events.change();
  }

  private async reload(): Promise<void> {
    if (this.conversation.conversationId) await this.isOpen(this.conversation.conversationId).catch(() => undefined);
    else await this.loadLast();
  }

  async isOpen(id: string): Promise<void> {
    const historyItems = await this.client.fullHistory(id);
    this.discardOrphaned();
    const unsent = this.conversation.conversationId === id ? this.conversation.bubbles.filter((d) => d.role === 'user' && (d.state === 'error' || d.state === 'sending')) : [];
    const z = fromHistory(id, historyItems.items);
    this.conversation = { ...z, bubbles: [...z.bubbles, ...unsent] };
    this.conversationToken += 1; // Otwarcie z inicjatywy użytkownika — startowe wczytanie nie może tego nadpisać.
    await this.remember(id);
    this.events.change();
  }

  fresh(): void {
    this.discardOrphaned();
    this.conversation = emptyConversation;
    this.conversationToken += 1;
    void this.remember(null);
    this.events.change();
  }

  /** Zakłada rozmowę dla pustego panelu; współbieżne „wyślij” dzielą jedno zalozRozmowe (bez dubla). Zwraca jej identyfikator. */
  private ensureConversation(title: string): Promise<string> {
    if (this.conversation.conversationId) return Promise.resolve(this.conversation.conversationId);
    if (!this.creating) {
      this.creating = (async () => {
        const fresh = await this.client.createConversation(title.slice(0, 60));
        this.conversation = { ...this.conversation, conversationId: fresh.conversationId };
        this.conversationToken += 1;
        await this.remember(fresh.conversationId);
        // Wcześniejsze, nieudane wpisy tej samej (pustej) rozmowy należą już do założonej rozmowy.
        for (const w of this.outbox) if (!w.conversationId) w.conversationId = fresh.conversationId;
        return fresh.conversationId;
      })();
      void this.creating.catch(() => undefined).finally(() => { this.creating = null; });
    }
    return this.creating;
  }

  /** Wysyła wiadomość; `title` — tytuł nowej rozmowy (bez bloku danych strony). */
  async send(text: string, title?: string): Promise<boolean> {
    const clean = text.trim();
    if (!clean) return false;
    const id = randomId();
    if (!this.conversation.conversationId) {
      try {
        await this.ensureConversation(title ?? clean);
      } catch (error) {
        this.conversation = markSent(addUserMessage(this.conversation, id, clean, shortTime(new Date().toISOString())), id, false);
        this.outbox.push({ id, text: clean, conversationId: '' });
        this.reportError(error);
        this.events.change();
        return false;
      }
    }
    this.conversation = addUserMessage(this.conversation, id, clean, shortTime(new Date().toISOString()));
    this.events.change();
    return this.sendOne(id, clean, this.conversation.conversationId!);
  }

  private async sendOne(id: string, text: string, conversationId: string): Promise<boolean> {
    if (!conversationId) return false; // Nigdy nie wołamy API z pustym identyfikatorem rozmowy.
    try {
      await this.client.send(conversationId, text, id);
      this.conversation = markSent(this.conversation, id, true);
      this.outbox = this.outbox.filter((w) => w.id !== id);
      this.events.change();
      return true;
    } catch (error) {
      this.conversation = markSent(this.conversation, id, false);
      if (!this.outbox.some((w) => w.id === id)) this.outbox.push({ id, text, conversationId });
      this.reportError(error);
      this.events.change();
      return false;
    }
  }

  /**
   * Zakłada rozmowę dla wpisu skrzynki bez rozmowy i wiąże go z nią. Jeśli panel jest nadal w pustej rozmowie (do niej należy
   * dymek wpisu), przejmuje ona założoną rozmowę. Nie używa bieżącej rozmowy — mogła się zmienić od porażki wysyłki.
   */
  private async bindToConversation(w: { id: string; text: string; conversationId: string }): Promise<string> {
    const fresh = await this.client.createConversation(w.text.slice(0, 60));
    w.conversationId = fresh.conversationId;
    if (!this.conversation.conversationId) {
      this.conversation = { ...this.conversation, conversationId: fresh.conversationId };
      await this.remember(fresh.conversationId);
    }
    return fresh.conversationId;
  }

  /** Porzuca wpisy skrzynki bez rozmowy (ich dymki żyły w pustej rozmowie, którą opuszczamy) i informuje o tym. */
  private discardOrphaned(): void {
    const before = this.outbox.length;
    this.outbox = this.outbox.filter((w) => w.conversationId);
    if (this.outbox.length < before) this.events.error(TEXT.conversation.unsentDiscarded);
  }

  async retryMessage(id: string): Promise<void> {
    const w = this.outbox.find((x) => x.id === id);
    if (!w) return;
    let conversationId = w.conversationId;
    if (!conversationId) {
      try { conversationId = await this.bindToConversation(w); } catch (error) { this.reportError(error); return; }
    }
    this.conversation = { ...this.conversation, bubbles: this.conversation.bubbles.map((d) => (d.id === id ? { ...d, state: 'sending' } : d)) };
    this.events.change();
    await this.sendOne(id, w.text, conversationId);
  }

  private async sendInbox(): Promise<void> {
    if (this.outboxSend) return; // Bez reentrancji: osierocony wpis (bez rozmowaId) nie może założyć dwóch rozmów równolegle.
    this.outboxSend = true;
    try {
      for (const w of [...this.outbox]) {
        if (!this.outbox.includes(w)) continue; // Wiadomość została porzucona w trakcie wysyłki, więc pętla ją pomija.
        let conversationId = w.conversationId;
        if (!conversationId) {
          try { conversationId = await this.bindToConversation(w); } catch (error) { this.reportError(error); continue; }
        }
        await this.sendOne(w.id, w.text, conversationId); // Błąd jednej pozycji nie wstrzymuje kolejnych.
      }
    } finally {
      this.outboxSend = false;
    }
  }

  private reportError(error: unknown): void {
    if (error instanceof CoreError) {
      if (error.offline) this.setConnection('offline');
      else this.events.error(error.message);
    } else {
      this.events.error('Nie udało się wykonać działania.');
    }
  }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
