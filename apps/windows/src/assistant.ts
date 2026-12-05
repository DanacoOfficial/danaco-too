// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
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
import { buildCommand, waitFor, ACTIONS, LIMIT_CONNECTIONS_MS, type Action } from './lib/assistant';
import { HelperVoice, voiceCommand, type Message, type VoiceState } from './lib/voice';
import { stateDescription } from '../../extension/src/lib/voice-logic.ts';
import { TEXT } from '../../web/src/text/pl.ts';
import { loadTheme } from '../../web/src/ui/theme.ts';

// motyw okna głównego (wspólny localStorage — okna pomocnicze na tym samym schemacie https)
const applyTheme = (): void => document.documentElement.setAttribute('data-theme', loadTheme());
applyTheme();
window.addEventListener('storage', applyTheme);
import type { WsSession, ConnectionState } from './lib/ws';

const root = document.getElementById('too-aplikacja')!;
let selection = '';
let conversation: ConversationState = emptyConversation('');
let session: WsSession | null = null;
let ready = false;
let connectionState: ConnectionState = 'niesparowane';
const G = TEXT.deviceFeatures.voice;
const voice = new HelperVoice({ state: renderVoice, error: showError, utterance: sendUtterance });

const closeAction = () => void call('zamknij_okno_pomocnicze', { label: 'pomocnik' });

function resultText(): string {
  return conversation.messages.filter((w) => w.role === 'assistant').map((w) => w.text).join('\n');
}

function refreshResult(): void {
  const slot = document.getElementById('too-pomocnik-wynik');
  if (!slot) return;
  const t = resultText();
  slot.textContent = t || (conversation.id ? '…' : '');
  const copy = document.getElementById('too-pomocnik-kopiuj') as HTMLButtonElement | null;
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
  const error = document.getElementById('too-pomocnik-blad');
  if (!error) return;
  error.replaceChildren(typeof k === 'string' ? tooError(k) : tooError(`${k.title} ${k.description}`));
}

const ICON: Record<VoiceState, string> = { idle: 'mikrofon', listening: 'stop', recognition: 'stop', waiting: 'stop', readout: 'glosnik' };

function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'too-ik');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/too-icons.svg#i-${name}`);
  svg.append(use);
  return svg;
}

function renderVoice(st: VoiceState): void {
  const button = document.getElementById('too-pomocnik-mikrofon');
  const description = document.getElementById('too-pomocnik-glos-stan');
  if (!button || !description) return;
  const label = st === 'bezczynny' ? G.button : st === 'sluchanie' ? G.finish : st === 'odczyt' ? G.interrupt : TEXT.general.cancel;
  button.dataset['stan'] = st;
  button.setAttribute('aria-pressed', String(st !== 'bezczynny'));
  button.setAttribute('aria-label', label);
  button.title = st === 'bezczynny' ? `${G.button} (Ctrl+Alt+M)` : label;
  button.replaceChildren(icon(ICON[st]), el('span', {}, st === 'bezczynny' ? G.button : label));
  description.textContent = stateDescription(st);
  description.dataset['stan'] = st;
  if (st === 'sluchanie') document.getElementById('too-pomocnik-blad')?.replaceChildren();
}

/**
 * Sesja WS musi być połączona przed wysłaniem polecenia (inaczej fragmenty odpowiedzi przepadają); najwyżej 5 s,
 * potem polecenie i tak idzie, a odpowiedź dociąga historia rozmowy.
 */
async function ensureSession(coreUrl: string): Promise<void> {
  session ??= startSession(coreUrl, onEvent, (s) => { connectionState = s; });
  await waitFor(() => connectionState === 'polaczono', LIMIT_CONNECTIONS_MS, { interrupt: () => connectionState === 'odwolane' });
}

/** Rozpoznana wypowiedź → nowa rozmowa pomocnika (zaznaczenie jako dane), odpowiedź strumieniem i odczyt. */
async function sendUtterance(text: string): Promise<boolean> {
  const utterance = document.getElementById('too-pomocnik-wypowiedz');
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

// Zapas, gdy gniazdo WS nie dostarcza strumienia (np. proxy bez /ws): odpowiedź z historii rozmowy co 1,5 s, najwyżej 90 s.
// Po chat.end (albo po upływie limitu) zawsze pobiera pełny tekst z historii i podmienia nim wynik — strumień mógł zgubić fragment.
async function pullFromHistory(id: string): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    await pause(1500);
    if (conversation.id !== id) return;
    const streamEnd = ready; // chat.end już był: odczyt wywołał strumień, historia tylko uzupełnia tekst
    try {
      const h = await api.historyItems(id);
      if (conversation.id !== id || !h.items.some((m) => m.role === 'assistant' && m.text)) continue;
      conversation = fromHistory(id, h.items);
      ready = true;
      refreshResult();
      if (!streamEnd) void voice.onAnswer(resultText(), true);
      return;
    } catch {
      /* chwilowy błąd sieci — kolejna próba */
    }
  }
}

async function run(d: Action): Promise<void> {
  const error = document.getElementById('too-pomocnik-blad')!;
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
    const b = el('button', { class: 'too-przycisk too-przycisk--maly', type: 'button', 'data-testid': `pomocnik-${d}` }, ACTIONS[d].label);
    b.addEventListener('click', () => void run(d));
    return b;
  });
  const copy = el('button', { class: 'too-przycisk too-przycisk--maly', id: 'too-pomocnik-kopiuj', type: 'button', disabled: true }, 'Kopiuj');
  copy.addEventListener('click', () => void navigator.clipboard.writeText(resultText()));
  const closeAction = el('button', { class: 'too-tytul__przycisk', type: 'button', 'aria-label': 'Zamknij pomocnika' }, '×');
  closeAction.addEventListener('click', () => { voice.cancel(); closeAction(); });
  const microphone = el('button', { class: 'too-przycisk too-przycisk--maly too-mikrofon', id: 'too-pomocnik-mikrofon', type: 'button', 'data-testid': 'pomocnik-glos', 'data-stan': 'bezczynny', 'aria-pressed': 'false' });
  microphone.addEventListener('click', () => voice.toggle());
  root.replaceChildren(
    el(
      'div',
      { class: 'too-pomocnik', 'data-testid': 'pomocnik', 'data-tauri-drag-region': '' },
      el('div', { class: 'too-pomocnik__gora', 'data-tauri-drag-region': '' }, el('strong', {}, 'Danaco Too'), closeAction),
      el('blockquote', { class: 'too-pomocnik__cytat', 'data-testid': 'pomocnik-zaznaczenie' }, selection ? selection.slice(0, 400) : 'Brak zaznaczonego tekstu.'),
      el('div', { class: 'too-pomocnik__akcje' }, microphone, ...buttons),
      el('div', { class: 'too-pomocnik__glos', id: 'too-pomocnik-glos-stan', role: 'status', 'aria-live': 'polite' }),
      el('div', { class: 'too-pomocnik__wypowiedz', id: 'too-pomocnik-wypowiedz', hidden: true }),
      el('div', { class: 'too-pomocnik__wynik', id: 'too-pomocnik-wynik', 'aria-live': 'polite' }),
      el('div', { id: 'too-pomocnik-blad' }),
      el('div', { class: 'too-pomocnik__akcje' }, copy),
    ),
  );
  renderVoice(voice.state);
}

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { voice.cancel(); closeAction(); } });
// Utrata ognia zamyka pomocnika — chyba że trwa rozmowa głosowa (nagranie, rozpoznanie, odczyt).
window.addEventListener('blur', () => setTimeout(() => !document.hasFocus() && voice.state === 'bezczynny' && closeAction(), 150));

/** Start rozmowy głosowej zlecony przez Rust (skrót, przybornik) — flaga odbierana raz, także gdy okno dopiero powstało. */
async function takeVoiceStart(): Promise<void> {
  if (await call<boolean>('pomocnik_odbierz_glos')) void voice.start();
}

void call<string>('zaznaczenie_biezace').then((t) => {
  selection = t;
  render();
  void takeVoiceStart();
});
void import('@tauri-apps/api/event').then((m) => {
  void m.listen<string>('pomocnik:zaznaczenie', (e) => {
    voice.cancel();
    selection = e.payload;
    conversation = emptyConversation('');
    render();
  });
  void m.listen('pomocnik:glos', () => void takeVoiceStart());
});
render();
