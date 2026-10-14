/**
 * Panel boczny Danaco Too (chrome.sidePanel). Cała treść z rdzenia i ze stron jest wstawiana wyłącznie jako
 * `textContent` — nigdy jako HTML. Kontekst karty jest pobierany tylko na żądanie użytkownika i wysyłany jako DANE.
 */
import { PENDING_KEY, type PendingRequest } from './lib/pending.ts';
import { activeTab, capturePage } from './lib/capture.ts';
import {
  composeMessage, dataBlock, INSTRUCTIONS, webContextBlock, type PageContext,
} from './lib/context.ts';
import { CoreClient, type ConnectionState } from './lib/core-client.ts';
import { isMailUrl, extractMessageId, insertReplyInPage } from './lib/mail.ts';
import { configuredCoreOrigin, configuredPaths } from './lib/paths.ts';
import { pairDevice, PairingError } from './lib/pairing.ts';
import { TurnTracker, type TurnTarget, type TurnView } from './lib/turn.ts';
import {
  chromeLocalState, DEVICE_STATE_KEY, forgetDevice, indexedDbWrapStore, loadSigner, type DeviceRecord,
} from './lib/vault.ts';

const $ = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Brak elementu #${id}`);
  return node as T;
};

const STATE_LABEL: Record<ConnectionState, [string, string]> = {
  idle: ['Niepołączono', ''],
  connecting: ['Łączenie…', ''],
  ready: ['Połączono', 'ok'],
  reconnecting: ['Ponawiam połączenie…', 'zle'],
  revoked: ['Urządzenie odwołane', 'zle'],
  unauthorized: ['Odmowa podpisu', 'zle'],
  closed: ['Rozłączono', ''],
};

const tracker = new TurnTracker();
let client: CoreClient | null = null;
let conversationId: string | null = null;
let turnTimer: ReturnType<typeof setTimeout> | undefined;
let liveBubble: HTMLElement | null = null;
let mailTab: { tabId: number; messageId: string } | null = null;
let draftText = '';
let queuedPending: PendingRequest | null = null;

function showNotice(text: string | null): void {
  const n = $('notice');
  n.hidden = !text;
  n.textContent = text ?? '';
}

function setStatus(state: ConnectionState, detail?: string): void {
  const [label, tone] = STATE_LABEL[state];
  const s = $('status');
  s.textContent = label;
  s.className = `plak ${tone}`.trim();
  s.title = detail ?? '';
  if (state === 'ready' && queuedPending) {
    const p = queuedPending;
    queuedPending = null;
    void runPending(p);
  }
  if (state === 'revoked' || state === 'unauthorized') showNotice(detail ?? label);
  else if (state === 'ready') showNotice(null);
}

// --- zakładki ---------------------------------------------------------------------------------------------------

function selectTab(name: 'chat' | 'page' | 'mail'): void {
  for (const t of ['chat', 'page', 'mail'] as const) {
    const on = t === name;
    const btn = $(`tab-btn-${t}`);
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
    $(`tab-${t}`).hidden = !on;
  }
  if (name === 'mail') void refreshMail();
}

function wireTabs(): void {
  for (const t of ['chat', 'page', 'mail'] as const) {
    $(`tab-btn-${t}`).addEventListener('click', () => selectTab(t));
  }
  document.querySelector('[role=tablist]')?.addEventListener('keydown', (e) => {
    const ev = e as KeyboardEvent;
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    const order = ['chat', 'page', 'mail'] as const;
    const cur = order.findIndex((t) => $(`tab-btn-${t}`).getAttribute('aria-selected') === 'true');
    const next = order[(cur + (ev.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length]!;
    selectTab(next);
    $(`tab-btn-${next}`).focus();
  });
}

// --- rozmowa ----------------------------------------------------------------------------------------------------

function addBubble(kind: 'ja' | 'too' | 'sys', text: string): HTMLElement {
  const b = document.createElement('div');
  b.className = `bab ${kind}`;
  b.textContent = text;
  const log = $('chat-log');
  log.append(b);
  log.scrollTop = log.scrollHeight;
  return b;
}

function renderTurn(view: TurnView): void {
  if (view.target === 'chat') {
    if (!liveBubble) liveBubble = addBubble('too', '');
    liveBubble.textContent = view.text || (view.done ? '(brak odpowiedzi)' : '');
    $('chat-log').scrollTop = $('chat-log').scrollHeight;
  } else if (view.target === 'summary') {
    $('page-result').hidden = false;
    $('page-result-text').textContent = view.text;
  } else {
    $('mail-result').hidden = false;
    $('mail-result-text').textContent = view.text;
    draftText = view.text;
    ($('mail-insert') as HTMLButtonElement).disabled = !(view.done && view.text && mailTab);
  }
  if (view.done) {
    liveBubble = null;
    clearTimeout(turnTimer);
    setBusy(false);
    if (view.reason === 'failed') showNotice('Rdzeń przerwał odpowiedź. Spróbuj ponownie.');
  }
}

function setBusy(busy: boolean): void {
  for (const id of ['chat-send', 'page-summarize', 'page-ask', 'mail-draft']) {
    ($(id) as HTMLButtonElement).disabled = busy || (id === 'mail-draft' && !mailTab);
  }
}

async function ensureConversation(): Promise<string> {
  if (conversationId) return conversationId;
  const stored = (await chrome.storage.session.get('conversationId'))['conversationId'];
  if (typeof stored === 'string') return (conversationId = stored);
  conversationId = await client!.createConversation('Przeglądarka');
  await chrome.storage.session.set({ conversationId });
  return conversationId;
}

async function runTurn(target: TurnTarget, text: string, shownUserText?: string): Promise<void> {
  if (!client || client.state !== 'ready') { showNotice('Brak połączenia z rdzeniem.'); return; }
  if (tracker.busy) return;
  showNotice(null);
  try {
    const conv = await ensureConversation();
    tracker.start(target, conv);
    setBusy(true);
    if (target === 'chat' && shownUserText) addBubble('ja', shownUserText);
    if (target === 'summary') { $('page-result').hidden = false; $('page-result-text').textContent = 'Streszczam…'; }
    if (target === 'draft') { $('mail-result').hidden = false; $('mail-result-text').textContent = 'Piszę projekt…'; }
    client.sendChat(conv, text);
    turnTimer = setTimeout(() => {
      const v = tracker.abort();
      if (v) { renderTurn(v); showNotice('Rdzeń nie odpowiedział w limicie czasu.'); }
    }, 90_000);
  } catch (e) {
    tracker.abort();
    setBusy(false);
    showNotice(e instanceof Error ? e.message : 'Nie udało się wysłać wiadomości.');
  }
}

async function currentContext(withText: boolean): Promise<PageContext | null> {
  const tab = await activeTab();
  if (tab?.id === undefined) return null;
  return capturePage(tab.id, withText, { title: tab.title ?? '', url: tab.url ?? '' });
}

function wireChat(): void {
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('chat-input') as HTMLTextAreaElement;
    const text = input.value.trim();
    if (!text) return;
    void (async () => {
      let block: string | undefined;
      if (($('chat-with-page') as HTMLInputElement).checked) {
        const ctx = await currentContext(false);
        if (ctx) block = webContextBlock(ctx, { selection: true });
        else showNotice('Nie udało się odczytać bieżącej karty.');
      }
      input.value = '';
      await runTurn('chat', composeMessage(text, block), text + (block ? '\n[dołączono kontekst karty jako dane]' : ''));
    })();
  });
  $('page-summarize').addEventListener('click', () => {
    void (async () => {
      const ctx = await currentContext(true);
      if (!ctx) return showNotice('Nie udało się odczytać bieżącej karty.');
      await runTurn('summary', composeMessage(INSTRUCTIONS.summarizePage, webContextBlock(ctx, { selection: true, pageText: true })));
    })();
  });
  $('page-ask').addEventListener('click', () => {
    void (async () => {
      const ctx = await currentContext(false);
      if (!ctx || !ctx.selection) return showNotice('Zaznacz tekst na stronie, a potem kliknij ponownie.');
      selectTab('chat');
      await runTurn('chat', composeMessage(INSTRUCTIONS.askSelection, webContextBlock(ctx, { selection: true })), `Zapytaj o zaznaczenie: „${ctx.selection.slice(0, 120)}”`);
    })();
  });
}

// --- zlecenia z menu kontekstowego ------------------------------------------------------------------------------

async function runPending(p: PendingRequest): Promise<void> {
  await chrome.storage.session.remove(PENDING_KEY);
  if (p.kind === 'ask-selection') {
    selectTab('chat');
    await runTurn('chat', composeMessage(INSTRUCTIONS.askSelection, webContextBlock(p.context, { selection: true })),
      `Zapytaj o zaznaczenie: „${p.context.selection.slice(0, 120)}”`);
  } else {
    selectTab('page');
    await runTurn('summary', composeMessage(INSTRUCTIONS.summarizePage, webContextBlock(p.context, { selection: true, pageText: true })));
  }
}

function acceptPending(p: PendingRequest | undefined): void {
  if (!p) return;
  if (client?.state === 'ready') void runPending(p);
  else queuedPending = p;
}

// --- poczta -----------------------------------------------------------------------------------------------------

async function refreshMail(): Promise<void> {
  const tab = await activeTab();
  const info = $('mail-info');
  const draftBtn = $('mail-draft') as HTMLButtonElement;
  mailTab = null;
  if (!tab?.url || tab.id === undefined) {
    info.textContent = 'Kliknij ikonę rozszerzenia na karcie poczty, aby udostępnić jej adres.';
  } else if (!isMailUrl(tab.url)) {
    info.textContent = 'Bieżąca karta nie jest pocztą Danaco Mail ani Nexus Mail.';
  } else {
    const messageId = extractMessageId(tab.url);
    if (!messageId) info.textContent = 'Otwórz wiadomość — nie rozpoznaję jej identyfikatora w adresie.';
    else {
      mailTab = { tabId: tab.id, messageId };
      info.textContent = `Wiadomość: ${messageId}. Rdzeń pobierze treść sam; rozszerzenie podaje tylko identyfikator.`;
    }
  }
  draftBtn.disabled = !mailTab || tracker.busy;
}

function wireMail(): void {
  $('mail-draft').addEventListener('click', () => {
    if (!mailTab) return;
    const block = dataBlock('mail', { messageId: mailTab.messageId });
    ($('mail-insert') as HTMLButtonElement).disabled = true;
    void runTurn('draft', composeMessage(INSTRUCTIONS.draftReply, block));
  });
  $('mail-insert').addEventListener('click', () => {
    if (!mailTab || !draftText) return;
    const info = $('mail-insert-info');
    void chrome.scripting
      .executeScript({ target: { tabId: mailTab.tabId }, func: insertReplyInPage, args: [draftText] })
      .then(([r]) => {
        const res = r?.result as { ok: boolean; reason?: string } | undefined;
        info.textContent = res?.ok ? 'Wstawiono do pola odpowiedzi. Sprawdź i wyślij sam.' : (res?.reason ?? 'Nie udało się wstawić.');
      })
      .catch(() => { info.textContent = 'Brak dostępu do karty poczty — kliknij ikonę rozszerzenia na tej karcie.'; });
  });
  chrome.tabs.onActivated.addListener(() => { if (!$('tab-mail').hidden) void refreshMail(); });
  chrome.tabs.onUpdated.addListener((_id, change) => { if (change.url && !$('tab-mail').hidden) void refreshMail(); });
}

// --- parowanie i start ------------------------------------------------------------------------------------------

function showPairView(): void {
  $('pair-view').hidden = false;
  $('main-view').hidden = true;
  setStatus('idle');
}

async function startClient(device: DeviceRecord): Promise<void> {
  $('pair-view').hidden = true;
  $('main-view').hidden = false;
  const signer = await loadSigner(indexedDbWrapStore, device.sealed);
  client?.close();
  client = new CoreClient({ origin: device.coreOrigin, deviceId: device.deviceId, signer, paths: configuredPaths() });
  client.on('state', setStatus);
  client.on('chunk', (chunk) => { const v = tracker.chunk(chunk); if (v) renderTurn(v); });
  client.on('end', (end) => { const v = tracker.end(end); if (v) renderTurn(v); });
  client.on('error', (code, message) => {
    const v = tracker.abort();
    if (v) renderTurn(v);
    showNotice(`Rdzeń zgłosił błąd ${code}${message ? `: ${message}` : ''}`);
  });
  client.connect();
}

function wirePairing(): void {
  $('pair-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const err = $('pair-error');
    const submit = $('pair-submit') as HTMLButtonElement;
    err.hidden = true;
    submit.disabled = true;
    void (async () => {
      try {
        const device = await pairDevice(
          configuredCoreOrigin(), ($('pair-code') as HTMLInputElement).value, ($('pair-name') as HTMLInputElement).value,
          { state: chromeLocalState, wrapStore: indexedDbWrapStore, paths: configuredPaths() },
        );
        ($('pair-code') as HTMLInputElement).value = '';
        await startClient(device);
      } catch (ex) {
        err.hidden = false;
        err.textContent = ex instanceof PairingError ? ex.message : 'Parowanie nie powiodło się.';
      } finally {
        submit.disabled = false;
      }
    })();
  });
  $('unpair').addEventListener('click', () => {
    client?.close();
    client = null;
    conversationId = null;
    void forgetDevice(chromeLocalState, indexedDbWrapStore)
      .then(() => chrome.storage.session.clear())
      .then(showPairView);
  });
}

async function main(): Promise<void> {
  document.documentElement.dataset['theme'] = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  wireTabs();
  wireChat();
  wireMail();
  wirePairing();
  chrome.storage.session.onChanged.addListener((changes) => {
    const p = changes[PENDING_KEY]?.newValue as PendingRequest | undefined;
    acceptPending(p);
  });
  const device = await chromeLocalState.get<DeviceRecord>(DEVICE_STATE_KEY);
  if (!device) return showPairView();
  const pending = (await chrome.storage.session.get(PENDING_KEY))[PENDING_KEY] as PendingRequest | undefined;
  acceptPending(pending);
  await startClient(device);
}

void main().catch((e) => showNotice(e instanceof Error ? e.message : 'Błąd uruchomienia panelu.'));
