// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/app.ts
// Responsibility:   Implements app.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Powłoka aplikacji: stan, kanał zdarzeń (WebSocket główny, SSE zapas), nawigacja i układ okna (według makiet too-02, too-05, too-07).
import type { ChatChunk, ChatEnd, ConversationInfo, Envelope, SystemSnapshot } from '@danaco-too/contract';
import { CoreError, CoreClient, SignatureRefusalCounter, channelAuthorizationError, errorReaction } from '../core/client.ts';
import { clockOffset } from '../core/time.ts';
import { IndexedDbStore, type Store, type Identity } from '../core/storage.ts';
import { generatePair, publicKeyBase64, handlesEd25519 } from '../core/signature.ts';
import { randomId } from '../core/encoding.ts';
import {
  shortTime, addUserMessage, retryDelayMs, markSent, emptyConversation, fromHistory, finishAnswer,
  applyFragment, type ConversationState,
} from '../core/conversation.ts';
import { wsAddress, WsChannelError, startWsChannel, type SocketFactory } from '../core/ws.ts';
import { escapeHtml, icon, badge } from './html.ts';
import { toggleTheme } from './theme.ts';
import { screenEntry, notificationEntry, notificationExit } from './motion.ts';
import type { App, MountScreen, ScreenName, Unmount, ConnectionState, Transport } from './types.ts';
import { ErrorHandlers, mountPairing } from './screen-pairing.ts';
import { t, TEXT } from '../text/pl.ts';
import { titleFromError } from './text-html.ts';
import { mountConversation, mountNowPanel } from './screen-conversation.ts';
import { mountHistory } from './screen-history.ts';
import { mountDecisions } from './screen-decisions.ts';
import { mountSettings } from './screen-settings.ts';
import { mountLog } from './screen-logs.ts';
import { mountApp } from './screen-apps.ts';
import { mountMemory } from './screen-memory.ts';
import { mountContext } from './screen-context.ts';
import { mountMessages } from './screen-messages.ts';
import { mountMore } from './screen-more.ts';

interface NavigationItem {
  appScreen: ScreenName;
  name: string;
  icon: string;
  mount: MountScreen;
  panel?: boolean;
}

/** Tablica zawiera moduły w pasku bocznym (kolejność według makiety too-02). */
const MODULES: NavigationItem[] = [
  { appScreen: 'conversation', name: TEXT.navigation.conversation, icon: 'conversation', mount: mountConversation, panel: true },
  { appScreen: 'context', name: TEXT.navigation.context, icon: 'context', mount: mountContext },
  { appScreen: 'decisions', name: TEXT.navigation.decisions, icon: 'decision', mount: mountDecisions },
  { appScreen: 'messages', name: TEXT.navigation.messages, icon: 'message', mount: mountMessages },
  { appScreen: 'memory', name: TEXT.navigation.memory, icon: 'memory', mount: mountMemory },
  { appScreen: 'log', name: TEXT.navigation.log, icon: 'log', mount: mountLog },
];
const REMAINING: NavigationItem[] = [
  { appScreen: 'history', name: TEXT.navigation.history, icon: 'conversation', mount: mountHistory },
  { appScreen: 'apps', name: TEXT.navigation.apps, icon: 'start', mount: mountApp },
  { appScreen: 'settings', name: TEXT.navigation.settings, icon: 'settings', mount: mountSettings },
  { appScreen: 'more', name: TEXT.navigation.more, icon: 'more', mount: mountMore },
];
const ALL = [...MODULES, ...REMAINING];

const CONVERSATION_KEY = 'too-conversation';
const IDLE_WINDOW_MS = 35_000;
const WS_PAUSE_MS = 60_000;

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

export function splitHash(hash: string): { appScreen: ScreenName; subpath: string } {
  const [name, ...rest] = hash.replace(/^#\/?/, '').split('?')[0]!.split('/');
  const known = ALL.some((p) => p.appScreen === name);
  return { appScreen: (known ? name : 'conversation') as ScreenName, subpath: rest.join('/') };
}

export class TooApp implements App {
  readonly client: CoreClient;
  identity: Identity | null = null;
  connection: ConnectionState = 'connecting';
  transport: Transport = null;
  snapshot: SystemSnapshot | null = null;
  conversation: ConversationState = emptyConversation;
  coreVersion = '';
  firstDecision: { id: string; title: string } | null = null;
  recentConversations: ConversationInfo[] = [];

  private root!: HTMLElement;
  private store: Store;
  private wsFactory: SocketFactory | undefined;
  private listeners = new Set<(k: Envelope) => void>();
  private changeListeners = new Set<() => void>();
  private unmountScreen: Unmount | null = null;
  private unmountPanel: Unmount | null = null;
  private currentScreen: string | null = null;
  private stopped = false;
  private control: AbortController | null = null;
  private lastSeq: number | null = null;
  private lastActivity = Date.now();
  /** Niewysłane wiadomości; `conversationId` pusty = rozmowa jeszcze nie założona (zakłada ją wyslijSkrzynke, nie bieżąca rozmowa). */
  private outbox: { id: string; text: string; conversationId: string }[] = [];
  private inCycle = false;
  private outboxSend = false;
  private clocks: number[] = [];
  private stateFetch = false;
  private retryState = false;
  /** Współdzielone zakładanie rozmowy: druga szybka wiadomość nowej rozmowy czeka na to samo żądanie, nie zakłada drugiej. */
  private conversationCreation: Promise<string> | null = null;
  /** Licznik otwarć rozmowy: starsze otworzRozmowe nie nadpisuje nowszego; fragmenty z kopert w trakcie pobierania buforujemy. */
  private openGeneration = 0;
  /** Bufor kopert strumienia (chat.chunk / chat.end), które dotarły w trakcie pobierania historii otwieranej rozmowy. */
  private openBuffer: { id: string; events: ({ kind: 'chunk'; c: ChatChunk; time: string } | { kind: 'end'; k: ChatEnd; time: string })[] } | null = null;
  private hadInterruption = false;
  private wsSince = 0;

  constructor(client: CoreClient = new CoreClient(''), store: Store = new IndexedDbStore(), wsFactory?: SocketFactory) {
    this.client = client;
    this.store = store;
    this.wsFactory = wsFactory;
  }

  // Ta sekcja dotyczy tematu: uruchomienie.
  async start(root: HTMLElement): Promise<void> {
    this.root = root;
    window.addEventListener('hashchange', () => this.showScreen());
    window.addEventListener('online', () => { if (this.identity) this.retryConnection(); });
    window.addEventListener('offline', () => this.setConnection('offline'));
    let identity: Identity | null = null;
    try {
      identity = await this.store.load();
    } catch {
      identity = null;
    }
    if (identity?.deviceId) await this.loginWith(identity);
    else this.showPairing();
  }

  private async loginWith(identity: Identity): Promise<void> {
    this.identity = identity;
    this.stopped = false;
    this.lastSeq = null;
    this.wsSince = 0;
    this.client.setIdentity({ deviceId: identity.deviceId!, privateKey: identity.keys.privateKey });
    this.buildShell();
    this.showScreen();
    void this.loadLastConversation();
    void this.streamLoop();
    void this.refreshState();
    this.clocks.push(window.setInterval(() => void this.refreshState(), 30_000));
    this.clocks.push(window.setInterval(() => {
      // Niezależnie od stanu „ok”: połączenie, które utknęło przed gotowością, też jest zrywane (poza oczekiwaniem na ponowienie).
      if (this.inCycle && Date.now() - this.lastActivity > IDLE_WINDOW_MS) this.control?.abort();
    }, 10_000));
    void this.client.health().then((z) => { this.coreVersion = z.version; this.notifyChange(); }).catch(() => undefined);
  }

  // Ta sekcja dotyczy tematu: parowanie.
  private showPairing(message?: string): void {
    this.stopConnection();
    this.unmountCurrent();
    this.root.innerHTML = '';
    const appWindow = document.createElement('div');
    appWindow.className = 'app-window';
    appWindow.innerHTML = `
      <header class="too-window__bar app-bar"><img src="/logo/too-symbol.svg" width="22" height="22" alt="">${escapeHtml(TEXT.app.name)}<div class="app-bar__end">${this.themeToggle()}</div></header>
      <main class="app-pairing" id="screen-root"></main>`;
    this.root.append(appWindow);
    appWindow.querySelector('[data-action=theme]')!.addEventListener('click', () => toggleTheme());
    mountPairing(this, appWindow.querySelector<HTMLElement>('#screen-root')!, message);
  }

  private themeToggle(): string {
    return `<button type="button" class="too-theme" data-action="theme" aria-label="${escapeHtml(TEXT.app.themeAria)}" title="${escapeHtml(TEXT.app.themeTitle)}"><span class="too-theme__knob"><span class="too-theme__sun">${icon('sun')}</span><span class="too-theme__moon">${icon('moon')}</span></span></button>`;
  }

  /** Generuje klucz Ed25519 (niewyeksportowywalny), rejestruje urządzenie kodem jednorazowym i zapisuje tożsamość. */
  async pair(code: string, name: string): Promise<void> {
    if (!handlesEd25519()) throw new ErrorHandlers();
    let identity = await this.store.load().catch(() => null);
    if (!identity) {
      const keys = await generatePair();
      identity = { keys, publicKey: await publicKeyBase64(keys.publicKey), createdAt: new Date().toISOString() };
      await this.store.save(identity);
    }
    const result = await this.client.register(code.replace(/[\s-]/g, '').toUpperCase(), name, identity.publicKey, identity.keys.privateKey);
    identity = { ...identity, deviceId: result.deviceId, name, level: result.level };
    await this.store.save(identity);
    await this.loginWith(identity);
  }

  /**
   * Odłącza urządzenie (Ustawienia). Błąd usunięcia tożsamości — na przykład odmowa Windows Hello — nie jest połykany: urządzenie
   * zostaje sparowane, a użytkownik widzi komunikat i zostaje w Ustawieniach.
   */
  async forgetDevice(): Promise<void> {
    try {
      await this.store.remove();
    } catch (error) {
      const refusal = String(error instanceof Error ? error.message : error).includes(TEXT.deviceFeatures.hello.refusal);
      this.toast(refusal ? TEXT.pairing.notDetachedNoConsent : TEXT.pairing.notDetachedError, 'error');
      return;
    }
    this.clearLocalState();
    this.showPairing(TEXT.pairing.detached);
  }

  private clearLocalState(): void {
    this.identity = null;
    this.client.setIdentity(null);
    this.conversation = emptyConversation;
    this.outbox = [];
    this.recentConversations = [];
    try { localStorage.removeItem(CONVERSATION_KEY); } catch { /* Magazyn jest niedostępny. */ }
  }

  /**
   * Rdzeń odwołał urządzenie (E_DEVICE_REVOKED / WS 4403) — jedyny przypadek, w którym tożsamość znika sama. Klucz jest już
   * bezwartościowy, więc usuwamy go bez zgody użytkownika (w Windows: osobna ścieżka bez Windows Hello, `invalidate`).
   */
  private async removeRevokedIdentity(): Promise<void> {
    this.stopConnection();
    this.identity = null;
    const store = this.store as Store & { invalidate?: () => Promise<void> };
    try {
      await (store.invalidate ? store.invalidate() : store.remove());
    } catch { /* Usunięcie nie powiodło się, więc użytkownik odłączy urządzenie ręcznie. */ }
    this.clearLocalState();
    this.showPairing(TEXT.pairing.revoked);
  }

  // Ta sekcja dotyczy tematu: powłoka.
  private buildShell(): void {
    this.root.innerHTML = '';
    const appWindow = document.createElement('div');
    appWindow.className = 'app-window';
    const sidePosition = (p: NavigationItem): string =>
      `<a class="too-side__item" href="#/${p.appScreen}" data-screen="${p.appScreen}">${icon(p.icon)}${escapeHtml(p.name)}<span class="app-counter" data-counter="${p.appScreen}" hidden></span></a>`;
    const bottomPosition = (p: NavigationItem): string =>
      `<a href="#/${p.appScreen}" data-screen="${p.appScreen}">${icon(p.icon)}${escapeHtml(p.name)}<span class="too-counter" data-counter="${p.appScreen}" hidden></span></a>`;
    appWindow.innerHTML = `
      <header class="too-window__bar app-bar"><img src="/logo/too-symbol.svg" width="22" height="22" alt="">${escapeHtml(TEXT.app.name)}
        <span id="bar-state"></span>
        <div class="app-bar__end">${this.themeToggle()}</div></header>
      <div class="app-body">
        <nav class="too-side app-side" aria-label="${escapeHtml(TEXT.navigation.aria)}">
          ${MODULES.map(sidePosition).join('')}
          <div class="too-side__header">${escapeHtml(TEXT.navigation.recentConversations)}</div>
          <div id="recent-conversations"></div>
          <div class="app-side__bottom">
            <a class="too-side__item" href="#/apps" data-screen="apps">${icon('start')}${escapeHtml(TEXT.navigation.apps)}</a>
            <a class="too-side__item" href="#/settings" data-screen="settings">${icon('settings')}${escapeHtml(TEXT.navigation.settings)}</a>
          </div>
        </nav>
        <main class="app-main" id="screen-root"></main>
        <aside class="app-panel" id="panel-now" aria-label="${escapeHtml(TEXT.now.title)}" hidden></aside>
      </div>
      <nav class="too-navigation-bottom app-bottom" aria-label="${escapeHtml(TEXT.navigation.ariaBottom)}">
        ${[MODULES[0]!, MODULES[1]!, MODULES[2]!].map(bottomPosition).join('')}
        <a href="#/more" data-screen="more">${icon('more')}${escapeHtml(TEXT.navigation.more)}</a>
      </nav>
      <div class="app-toasty" id="toasty" aria-live="polite"></div>`;
    this.root.append(appWindow);
    appWindow.querySelector('[data-action=theme]')!.addEventListener('click', () => toggleTheme());
    this.onChange(() => { this.renderBar(); this.renderCountersAndConversations(); });
    this.renderBar();
    this.renderCountersAndConversations();
  }

  private renderBar(): void {
    const el = this.root.querySelector('#bar-state');
    if (!el) return;
    const transportName = this.transport === 'ws' ? TEXT.connection.ws : this.transport === 'sse' ? TEXT.connection.sse : '';
    el.setAttribute('data-transport', this.transport ?? '');
    el.setAttribute('title', transportName ? t(TEXT.connection.title, { method: transportName }) : TEXT.connection.missing);
    el.innerHTML = this.connection === 'ok'
      ? badge('ok', TEXT.connection.connected)
      : this.connection === 'connecting' ? badge('accent', TEXT.connection.connecting) : badge('error', TEXT.connection.disconnected);
  }

  private renderCountersAndConversations(): void {
    const decisions = this.snapshot?.pendingDecisions ?? 0;
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-counter=decisions]')) {
      el.hidden = decisions === 0;
      el.textContent = String(decisions);
      el.className = el.classList.contains('too-counter') ? 'too-counter' : 'too-badge too-badge--decision too-badge--without-dots app-counter';
    }
    const list = this.root.querySelector<HTMLElement>('#recent-conversations');
    if (list) {
      list.innerHTML = this.recentConversations.length === 0
        ? `<span class="app-side__empty">${escapeHtml(TEXT.navigation.noConversations)}</span>`
        : this.recentConversations.slice(0, 5).map((r) =>
          `<a class="too-side__item app-conversation-item" href="#/conversation" data-conversation="${escapeHtml(r.conversationId)}"${this.conversation.conversationId === r.conversationId ? ' aria-current="true"' : ''}><span class="app-truncate">${escapeHtml(r.title || TEXT.navigation.untitledConversation)}</span></a>`).join('')
        + `<a class="too-side__item" href="#/history" data-screen="history">${escapeHtml(TEXT.navigation.allConversations)}</a>`;
      for (const a of list.querySelectorAll<HTMLElement>('[data-conversation]')) {
        a.addEventListener('click', (z) => { z.preventDefault(); void this.openConversation(a.dataset['conversation']!).then(() => this.go('conversation')).catch(() => this.toast(TEXT.conversation.openError, 'error')); });
      }
    }
  }

  private unmountCurrent(): void {
    this.unmountScreen?.();
    this.unmountScreen = null;
    this.unmountPanel?.();
    this.unmountPanel = null;
    this.currentScreen = null;
  }

  private showScreen(): void {
    if (!this.identity) return;
    const { appScreen, subpath } = splitHash(location.hash);
    const position = ALL.find((p) => p.appScreen === appScreen) ?? MODULES[0]!;
    const old = this.root.querySelector<HTMLElement>('#screen-root');
    if (!old) return;
    const key = `${position.appScreen}/${subpath}`;
    if (this.currentScreen === key) return;
    this.unmountCurrent();
    this.currentScreen = key;
    // Świeży element na każdy ekran: słuchacze zdarzeń poprzednich ekranów nie przechodzą na kolejne (brak podwójnych działań).
    const root = old.cloneNode(false) as HTMLElement;
    old.replaceWith(root);
    const activeSection = position.appScreen === 'history' ? 'conversation' : position.appScreen;
    for (const a of this.root.querySelectorAll<HTMLElement>('[data-screen]')) {
      if (a.dataset['screen'] === activeSection || (position.appScreen === 'history' && a.dataset['screen'] === 'history')) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    const panel = this.root.querySelector<HTMLElement>('#panel-now');
    if (panel) {
      panel.hidden = !position.panel;
      panel.innerHTML = '';
      if (position.panel) this.unmountPanel = mountNowPanel(this, panel);
    }
    this.unmountScreen = position.mount(this, root, subpath) ?? null;
    screenEntry(root);
    document.title = t(TEXT.app.windowTitle, { appScreen: position.name });
  }

  go(appScreen: ScreenName, subpath = ''): void {
    const target = `#/${appScreen}${subpath ? `/${subpath}` : ''}`;
    if (location.hash === target) { this.currentScreen = null; this.showScreen(); }
    else location.hash = target;
  }

  toast(text: string, kind: 'info' | 'error' = 'info'): void {
    const container = this.root.querySelector('#toasty');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `too-toast too-glass app-toast${kind === 'error' ? ' app-toast--error' : ''}`;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    el.innerHTML = `<span class="too-icon-background too-icon-background--${kind === 'error' ? 'error' : 'ok'}" style="width:30px;height:30px">${icon(kind === 'error' ? 'warning' : 'ok', true)}</span><div class="too-list__title"></div>`;
    el.querySelector('.too-list__title')!.textContent = text;
    container.append(el);
    notificationEntry(el);
    setTimeout(() => notificationExit(el, () => el.remove()), 6000);
  }

  // Ta sekcja dotyczy tematu: zdarzenia.
  listen(fn: (envelope: Envelope) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onChange(fn: () => void): () => void {
    this.changeListeners.add(fn);
    return () => this.changeListeners.delete(fn);
  }

  private notifyChange(): void {
    for (const f of this.changeListeners) f();
  }

  private setConnection(state: ConnectionState): void {
    if (this.connection === state) return;
    if (state === 'offline') { this.hadInterruption = true; this.transport = null; }
    this.connection = state;
    this.notifyChange();
  }

  private setTransport(transport: Transport): void {
    if (this.transport === transport) return;
    this.transport = transport;
    this.notifyChange();
  }

  private stopConnection(): void {
    this.stopped = true;
    this.control?.abort();
    for (const z of this.clocks) clearInterval(z);
    this.clocks = [];
    this.changeListeners.clear();
    this.listeners.clear();
    this.transport = null;
  }

  private retryConnection(): void {
    this.control?.abort();
  }

  /** Jeden cykl połączenia: najpierw WebSocket, a gdy nie dojdzie do gotowości — zapas SSE. Zwraca po zamknięciu kanału. */
  private async connectionCycle(control: AbortController, onReady: () => void): Promise<void> {
    const identity = this.identity!;
    if (typeof WebSocket !== 'undefined' && Date.now() >= this.wsSince) {
      try {
        await startWsChannel(
          { address: wsAddress(location), deviceId: identity.deviceId!, privateKey: identity.keys.privateKey, lastId: this.lastSeq, factory: this.wsFactory, onActivity: () => { this.lastActivity = Date.now(); } },
          (k) => this.handle(k), control.signal, () => { this.setTransport('ws'); onReady(); },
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
      () => { this.setTransport('sse'); onReady(); }, () => { this.lastActivity = Date.now(); });
  }

  private async streamLoop(): Promise<void> {
    let attempt = 0;
    const refusals = new SignatureRefusalCounter();
    while (this.identity && !this.stopped) {
      const control = new AbortController();
      this.control = control;
      this.lastActivity = Date.now();
      const offsetAtStart = clockOffset();
      this.inCycle = true;
      try {
        await this.connectionCycle(control, () => { attempt = 0; refusals.reset(); this.lastActivity = Date.now(); });
      } catch (error) {
        const reaction = errorReaction(error);
        if (reaction === 'revoked') {
          await this.removeRevokedIdentity();
          return;
        }
        if (reaction === 'denial-signature') {
          // 401 / 4401 nie kasuje tożsamości: najczęściej to zegar urządzenia (klient poprawia go z nagłówka Date) albo
          // uśpienie komputera. Ponawiamy z narastającym opóźnieniem; dopiero seria odmów przy skorygowanym zegarze
          // kończy się propozycją ponownego parowania (bez automatycznego kasowania).
          if (refusals.refusal(clockOffset() !== offsetAtStart)) this.toast(TEXT.pairing.proposeRepairing, 'error');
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
        if (this.hadInterruption && payload['resumed'] !== true) void this.reloadConversation();
        this.hadInterruption = false;
        void this.sendInbox();
        void this.refreshState();
        break;
      case 'chat.chunk': {
        const c = payload as unknown as ChatChunk;
        const time = shortTime(envelope.timestamp);
        if (this.openBuffer && c.conversationId === this.openBuffer.id) this.openBuffer.events.push({ kind: 'chunk', c, time });
        this.conversation = applyFragment(this.conversation, c.conversationId, c.index, c.text, time);
        break;
      }
      case 'chat.end': {
        const k = payload as unknown as ChatEnd;
        const time = shortTime(envelope.timestamp);
        if (this.openBuffer && k.conversationId === this.openBuffer.id) this.openBuffer.events.push({ kind: 'end', k, time });
        this.conversation = finishAnswer(this.conversation, k.conversationId, k.reason, time);
        void this.refreshConversations();
        break;
      }
      case 'error':
        if (payload['code'] === 'E_RESUME_GAP') { this.lastSeq = null; void this.reloadConversation(); void this.refreshState(); }
        break;
      case 'notify.created':
        this.toast(String(payload['title'] ?? TEXT.general.newNotification));
        void this.refreshState();
        break;
      case 'decisions.pending':
      case 'agents.state':
      case 'queue.changed':
        void this.refreshState();
        break;
      default:
        break;
    }
    for (const f of this.listeners) f(envelope);
  }

  async refreshState(): Promise<void> {
    if (!this.identity) return;
    // Żądanie w trakcie: zamiast gubić odświeżenie, zaznaczamy „ponów” i powtarzamy po zakończeniu bieżącego (w finally).
    if (this.stateFetch) { this.retryState = true; return; }
    this.stateFetch = true;
    try {
      this.snapshot = await this.client.state();
      if (this.snapshot.pendingDecisions > 0) {
        const list = await this.client.decisions('pending').catch(() => null);
        const first = list?.items[0];
        this.firstDecision = first ? { id: first.id, title: first.title } : null;
      } else {
        this.firstDecision = null;
      }
      void this.refreshConversations();
      if (this.connection === 'offline') this.retryConnection();
      this.notifyChange();
    } catch (error) {
      if (error instanceof CoreError && error.offline) this.setConnection('offline');
    } finally {
      this.stateFetch = false;
      if (this.retryState) { this.retryState = false; void this.refreshState(); }
    }
  }

  private async refreshConversations(): Promise<void> {
    try {
      this.recentConversations = (await this.client.conversations(6)).items;
      this.renderCountersAndConversations();
    } catch { /* Lista jest pomocnicza, więc błąd nie przeszkadza. */ }
  }

  // Ta sekcja dotyczy tematu: rozmowa.
  private rememberConversation(id: string | null): void {
    try {
      if (id) localStorage.setItem(CONVERSATION_KEY, id);
      else localStorage.removeItem(CONVERSATION_KEY);
    } catch { /* Magazyn jest niedostępny. */ }
  }

  private async loadLastConversation(): Promise<void> {
    let id: string | null = null;
    try { id = localStorage.getItem(CONVERSATION_KEY); } catch { /* Magazyn jest niedostępny. */ }
    if (!id) return;
    await this.openConversation(id).catch(() => undefined);
  }

  private async reloadConversation(): Promise<void> {
    if (this.conversation.conversationId) await this.openConversation(this.conversation.conversationId).catch(() => undefined);
  }

  private notifyUi(): void {
    for (const f of this.listeners) f({ type: 'ui.conversation', id: '', sessionId: '', payload: {}, status: 'ok', timestamp: new Date().toISOString() });
  }

  async openConversation(id: string): Promise<void> {
    const gen = ++this.openGeneration;
    // Bufor na fragmenty strumienia, które dojdą w trakcie pobierania historii — historia z rdzenia może ich jeszcze nie zawierać.
    const buffer: NonNullable<TooApp['openBuffer']> = { id, events: [] };
    this.openBuffer = buffer;
    let historyItems: Awaited<ReturnType<CoreClient['fullHistory']>>;
    try {
      historyItems = await this.client.fullHistory(id);
    } catch (error) {
      if (this.openBuffer === buffer) this.openBuffer = null;
      throw error;
    }
    // Nowsze otwarcie (wyścig dwóch otworzRozmowe) przejęło bufor i stan — porzucamy nieaktualny wynik.
    if (gen !== this.openGeneration) return;
    this.openBuffer = null;
    this.discardOrphaned();
    const unsent = this.conversation.conversationId === id ? this.conversation.bubbles.filter((d) => d.role === 'user' && (d.state === 'error' || d.state === 'sending')) : [];
    this.conversation = fromHistory(id, historyItems.items);
    // Nakładamy zbuforowane fragmenty na odbudowaną historię (pominie te, które historia już zawiera — kontrola numeru fragmentu).
    for (const z of buffer.events) {
      if (z.kind === 'chunk') this.conversation = applyFragment(this.conversation, z.c.conversationId, z.c.index, z.c.text, z.time);
      else this.conversation = finishAnswer(this.conversation, z.k.conversationId, z.k.reason, z.time);
    }
    this.conversation = { ...this.conversation, bubbles: [...this.conversation.bubbles, ...unsent] };
    this.rememberConversation(id);
    this.notifyChange();
    this.notifyUi();
  }

  newConversation(): void {
    this.discardOrphaned();
    this.conversation = emptyConversation;
    this.rememberConversation(null);
    this.notifyUi();
  }

  /**
   * Zapewnia identyfikator rozmowy: zwraca bieżący albo zakłada nowy. Współdzieli jedno żądanie zalozRozmowe między
   * równoległe wywołania (dwie szybkie wiadomości nowej rozmowy nie zakładają dwóch rozmów). Po zakończeniu żądania
   * (sukces lub błąd) uchwyt jest zerowany, więc po porażce można spróbować ponownie, a po nowej rozmowie — założyć kolejną.
   */
  private ensureConversation(title: string): Promise<string> {
    if (this.conversation.conversationId) return Promise.resolve(this.conversation.conversationId);
    if (!this.conversationCreation) {
      this.conversationCreation = this.client.createConversation(title).then((fresh) => {
        this.conversation = { ...this.conversation, conversationId: fresh.conversationId };
        this.rememberConversation(fresh.conversationId);
        // Wcześniejsze, nieudane wpisy tej samej (pustej) rozmowy należą już do założonej rozmowy.
        for (const w of this.outbox) if (!w.conversationId) w.conversationId = fresh.conversationId;
        return fresh.conversationId;
      });
      void this.conversationCreation.catch(() => undefined).finally(() => { this.conversationCreation = null; });
    }
    return this.conversationCreation;
  }

  async sendMessage(text: string): Promise<void> {
    const clean = text.trim();
    if (!clean) return;
    const id = randomId();
    let conversationId: string;
    try {
      conversationId = await this.ensureConversation(clean.slice(0, 60));
    } catch (error) {
      this.conversation = addUserMessage(this.conversation, id, clean, shortTime(new Date().toISOString()));
      this.conversation = markSent(this.conversation, id, false);
      this.outbox.push({ id, text: clean, conversationId: '' });
      this.notifyUi();
      this.reportError(error);
      return;
    }
    this.conversation = addUserMessage(this.conversation, id, clean, shortTime(new Date().toISOString()));
    this.notifyUi();
    await this.sendOne(id, clean, conversationId);
  }

  private async sendOne(id: string, text: string, conversationId: string): Promise<boolean> {
    if (!conversationId) return false; // Nigdy nie wołamy API z pustym identyfikatorem rozmowy.
    try {
      await this.client.send(conversationId, text, id);
      this.conversation = markSent(this.conversation, id, true);
      this.outbox = this.outbox.filter((w) => w.id !== id);
      this.notifyUi();
      return true;
    } catch (error) {
      this.conversation = markSent(this.conversation, id, false);
      if (!this.outbox.some((w) => w.id === id)) this.outbox.push({ id, text, conversationId });
      this.notifyUi();
      this.reportError(error);
      return false;
    }
  }

  private reportError(error: unknown): void {
    if (error instanceof CoreError) {
      if (error.offline) this.setConnection('offline');
      else this.toast(error.message, 'error');
    } else {
      this.toast(titleFromError(error, TEXT.general.actionError), 'error');
    }
  }

  /**
   * Zakłada rozmowę dla wpisu skrzynki bez rozmowy i wiąże go z nią. Jeśli ekran jest nadal w pustej rozmowie (do niej należy
   * dymek wpisu), przejmuje ona założoną rozmowę. Nie używa bieżącej rozmowy — mogła się zmienić od porażki wysyłki.
   */
  private async bindToConversation(w: { id: string; text: string; conversationId: string }): Promise<string> {
    const fresh = await this.client.createConversation(w.text.slice(0, 60));
    w.conversationId = fresh.conversationId;
    if (!this.conversation.conversationId) {
      this.conversation = { ...this.conversation, conversationId: fresh.conversationId };
      this.rememberConversation(fresh.conversationId);
    }
    return fresh.conversationId;
  }

  /** Porzuca wpisy skrzynki bez rozmowy (ich dymki żyły w pustej rozmowie, którą opuszczamy) i informuje o tym. */
  private discardOrphaned(): void {
    const before = this.outbox.length;
    this.outbox = this.outbox.filter((w) => w.conversationId);
    if (this.outbox.length < before) this.toast(TEXT.conversation.unsentDiscarded, 'error');
  }

  async retryMessage(id: string): Promise<void> {
    const w = this.outbox.find((x) => x.id === id);
    if (!w) return;
    let conversationId = w.conversationId;
    if (!conversationId) {
      try { conversationId = await this.bindToConversation(w); } catch (error) { this.reportError(error); return; }
    }
    this.conversation = { ...this.conversation, bubbles: this.conversation.bubbles.map((d) => (d.id === id ? { ...d, state: 'sending' } : d)) };
    this.notifyUi();
    await this.sendOne(id, w.text, conversationId);
  }

  private async sendInbox(): Promise<void> {
    if (this.outboxSend) return;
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
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
