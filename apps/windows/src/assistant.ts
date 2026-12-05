// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/windows/src/assistant.ts
// Responsibility:   Implements assistant.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Pomocnik przy kursorze: dymek przy zaznaczonym tekście. Zaznaczenie jest wyłącznie danymi — nie poleceniem.
// Rozmowa głosowa (przycisk mikrofonu, skrót Ctrl+Alt+M, „Mów” w przyborniku): wypowiedź rozpoznaje rdzeń, odpowiedź jest
// czytana na głos; zaznaczony tekst (jeśli jest) trafia do polecenia jako dane.
import './styles.css';
import type { ChatChunk, ChatEnd, Envelope } from '@danaco-too/contract';
import { tooError } from './components/too-elements';
import { emptyConversation, applyFragment, applyEnd, fromHistory, type ConversationState } from './lib/chat';
import { el } from './lib/dom';
import { call } from './lib/bridge';
import { api, fetchState, startSession } from './lib/session';
import { buildCommand, waitFor, ACTIONS, CONNECTION_LIMIT_MS, type Action } from './lib/assistant';
import { HelperVoice, voiceCommand, type Message, type VoiceState } from './lib/voice';
import { stateDescription } from '../../extension/src/lib/voice-logic.ts';
import { TEXT } from '../../web/src/text/pl.ts';
import { loadTheme } from '../../web/src/ui/theme.ts';

// Funkcja stosuje motyw okna głównego (wspólny localStorage — okna pomocnicze na tym samym schemacie https).
const applyTheme = (): void => document.documentElement.setAttribute('data-theme', loadTheme());
applyTheme();
window.addEventListener('storage', applyTheme);
import type { WsSession, ConnectionState } from './lib/ws';

const root = document.getElementById('too-app')!;
let selection = '';
let conversation: ConversationState = emptyConversation('');
let session: WsSession | null = null;
let ready = false;
let connectionState: ConnectionState = 'unpaired';
const G = TEXT.deviceFeatures.voice;
const voice = new HelperVoice({ state: renderVoice, error: showError, utterance: sendUtterance });

const closeHelper = () => void call('close_helper_window', { label: 'helper' });

function resultText(): string {
  return conversation.messages.filter((w) => w.role === 'assistant').map((w) => w.text).join('\n');
}

function refreshResult(): void {
  const slot = document.getElementById('too-helper-result');
  if (!slot) return;
  const t = resultText();
  slot.textContent = t || (conversation.id ? '…' : '');
  const copy = document.getElementById('too-helper-copy') as HTMLButtonElement | null;
  if (copy) copy.disabled = !(ready && t);
}

function onEvent(k: Envelope): void {
  if (k.type === 'chat.chunk') {
    conversation = applyFragment(conversation, k.payload as unknown as ChatChunk);
  } else if (k.type === 'chat.end') {
    const end = k.payload as unknown as ChatEnd;
    if (end.conversationId !== conversation.id) return;
    conversation = applyEnd(conversation, end);
    ready = true;
    void voice.onAnswer(resultText(), end.reason === 'complete');
  } else if (k.type === 'error') {
    voice.onError((k.payload as { code?: string }).code);
    return;
  } else return;
  refreshResult();
}

function showError(k: Message | string): void {
  const error = document.getElementById('too-helper-error');
  if (!error) return;
  error.replaceChildren(typeof k === 'string' ? tooError(k) : tooError(`${k.title} ${k.description}`));
}

const ICON: Record<VoiceState, string> = { idle: 'microphone', listening: 'stop', recognition: 'stop', waiting: 'stop', readout: 'speaker' };

function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'too-icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/too-icons.svg#i-${name}`);
  svg.append(use);
  return svg;
}

function renderVoice(st: VoiceState): void {
  const button = document.getElementById('too-helper-microphone');
  const description = document.getElementById('too-helper-voice-state');
  if (!button || !description) return;
  const label = st === 'idle' ? G.button : st === 'listening' ? G.finish : st === 'readout' ? G.interrupt : TEXT.general.cancel;
  button.dataset['state'] = st;
  button.setAttribute('aria-pressed', String(st !== 'idle'));
  button.setAttribute('aria-label', label);
  button.title = st === 'idle' ? `${G.button} (Ctrl+Alt+M)` : label;
  button.replaceChildren(icon(ICON[st]), el('span', {}, st === 'idle' ? G.button : label));
  description.textContent = stateDescription(st);
  description.dataset['state'] = st;
  if (st === 'listening') document.getElementById('too-helper-error')?.replaceChildren();
}

/**
 * Sesja WS musi być połączona przed wysłaniem polecenia (inaczej fragmenty odpowiedzi przepadają); najwyżej 5 s,
 * potem polecenie i tak idzie, a odpowiedź dociąga historia rozmowy.
 */
async function ensureSession(coreUrl: string): Promise<void> {
  session ??= startSession(coreUrl, onEvent, (s) => { connectionState = s; });
  await waitFor(() => connectionState === 'connected', CONNECTION_LIMIT_MS, { interrupt: () => connectionState === 'revoked' });
}

/** Funkcja zamienia rozpoznaną wypowiedź na nową rozmowę pomocnika (zaznaczenie jako dane), odpowiedź strumieniem i odczyt. */
async function sendUtterance(text: string): Promise<boolean> {
  const utterance = document.getElementById('too-helper-utterance');
  if (utterance) { utterance.textContent = `„${text}”`; utterance.hidden = false; }
  try {
    const state = await fetchState();
    if (!state.paired) throw new Error('Urządzenie nie jest sparowane — otwórz okno główne.');
    await ensureSession(state.coreUrl);
    const r = await api.createConversation(`Pomocnik: ${G.button.toLowerCase()}`);
    conversation = emptyConversation(r.conversationId);
    ready = false;
    refreshResult();
    await api.send(r.conversationId, voiceCommand(text, selection), crypto.randomUUID());
    void pullFromHistory(r.conversationId);
    return true;
  } catch (e) {
    showError(e instanceof Error ? e.message : String(e));
    return false;
  }
}

const pause = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

// Zapas, gdy gniazdo WS nie dostarcza strumienia (na przykład proxy bez /ws): odpowiedź z historii rozmowy co 1,5 s, najwyżej 90 s.
// Po chat.end (albo po upływie limitu) zawsze pobiera pełny tekst z historii i podmienia nim wynik — strumień mógł zgubić fragment.
async function pullFromHistory(id: string): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    await pause(1500);
    if (conversation.id !== id) return;
    const streamEnd = ready; // Chat.end już był: odczyt wywołał strumień, historia tylko uzupełnia tekst.
    try {
      const h = await api.historyItems(id);
      if (conversation.id !== id || !h.items.some((m) => m.role === 'assistant' && m.text)) continue;
      conversation = fromHistory(id, h.items);
      ready = true;
      refreshResult();
      if (!streamEnd) void voice.onAnswer(resultText(), true);
      return;
    } catch {
      /* Chwilowy błąd sieci powoduje kolejną próbę. */
    }
  }
}

async function run(d: Action): Promise<void> {
  const error = document.getElementById('too-helper-error')!;
  error.replaceChildren();
  const command = buildCommand(d, selection);
  if (!command) return void error.replaceChildren(tooError('Zaznacz tekst w dowolnej aplikacji i wywołaj pomocnika ponownie.'));
  try {
    const state = await fetchState();
    if (!state.paired) throw new Error('Urządzenie nie jest sparowane — otwórz okno główne.');
    await ensureSession(state.coreUrl);
    const r = await api.createConversation(`Pomocnik: ${ACTIONS[d].label}`);
    conversation = emptyConversation(r.conversationId);
    ready = false;
    refreshResult();
    await api.send(r.conversationId, command, crypto.randomUUID());
    void pullFromHistory(r.conversationId);
  } catch (e) {
    error.replaceChildren(tooError(e instanceof Error ? e.message : String(e)));
  }
}

function render(): void {
  const buttons = (Object.keys(ACTIONS) as Action[]).map((d) => {
    const b = el('button', { class: 'too-button too-button--small', type: 'button', 'data-testid': `helper-${d}` }, ACTIONS[d].label);
    b.addEventListener('click', () => void run(d));
    return b;
  });
  const copy = el('button', { class: 'too-button too-button--small', id: 'too-helper-copy', type: 'button', disabled: true }, 'Kopiuj');
  copy.addEventListener('click', () => void navigator.clipboard.writeText(resultText()));
  const closeButton = el('button', { class: 'too-title__button', type: 'button', 'aria-label': 'Zamknij pomocnika' }, '×');
  closeButton.addEventListener('click', () => { voice.cancel(); closeHelper(); });
  const microphone = el('button', { class: 'too-button too-button--small too-microphone', id: 'too-helper-microphone', type: 'button', 'data-testid': 'helper-voice', 'data-state': 'idle', 'aria-pressed': 'false' });
  microphone.addEventListener('click', () => voice.toggle());
  root.replaceChildren(
    el(
      'div',
      { class: 'too-helper', 'data-testid': 'helper', 'data-tauri-drag-region': '' },
      el('div', { class: 'too-helper__top', 'data-tauri-drag-region': '' }, el('strong', {}, 'Danaco Too'), closeButton),
      el('blockquote', { class: 'too-helper__quote', 'data-testid': 'helper-selection' }, selection ? selection.slice(0, 400) : 'Brak zaznaczonego tekstu.'),
      el('div', { class: 'too-helper__actions' }, microphone, ...buttons),
      el('div', { class: 'too-helper__voice', id: 'too-helper-voice-state', role: 'status', 'aria-live': 'polite' }),
      el('div', { class: 'too-helper__utterance', id: 'too-helper-utterance', hidden: true }),
      el('div', { class: 'too-helper__result', id: 'too-helper-result', 'aria-live': 'polite' }),
      el('div', { id: 'too-helper-error' }),
      el('div', { class: 'too-helper__actions' }, copy),
    ),
  );
  renderVoice(voice.state);
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { voice.cancel(); closeHelper(); } });
// Utrata ognia zamyka pomocnika — chyba że trwa rozmowa głosowa (nagranie, rozpoznanie, odczyt).
window.addEventListener('blur', () => setTimeout(() => !document.hasFocus() && voice.state === 'idle' && closeHelper(), 150));

/** Start rozmowy głosowej zlecony przez Rust (skrót, przybornik) — flaga odbierana raz, także gdy okno dopiero powstało. */
async function takeVoiceStart(): Promise<void> {
  if (await call<boolean>('helper_take_voice')) void voice.start();
}

void call<string>('current_selection').then((t) => {
  selection = t;
  render();
  void takeVoiceStart();
});
void import('@tauri-apps/api/event').then((m) => {
  void m.listen<string>('helper:selection', (e) => {
    voice.cancel();
    selection = e.payload;
    conversation = emptyConversation('');
    render();
  });
  void m.listen('helper:voice', () => void takeVoiceStart());
});
render();

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
