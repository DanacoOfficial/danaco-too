// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/extension/src/panel.ts
// Responsibility:   Implements panel.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Panel boczny Danaco Too: logowanie (parowanie kodem jednorazowym), rozmowa na żywo (WebSocket /ws, zapas SSE),
// „zapytaj o tę stronę” z kartą zgody — treść strony opuszcza przeglądarkę dopiero po kliknięciu „Dołącz do pytania”.
import type { Bubble } from '../../web/src/core/conversation.ts';
import { cleanPairingCode, length, pairingCode, attachValidation, setFieldClasses, required } from '../../web/src/ui/validation.ts';

// Ten kod włącza walidację pól z komunikatami z contracts/schemas/text-pl.json (TEKST.walidacja) na klasach pól rozszerzenia.
setFieldClasses({ field: 'field', message: 'field__description', error: 'field--error' });
import { TEXT, t as template } from '../../web/src/text/pl.ts';
import { h, icon, message, badge, clear } from './lib/dom.ts';
import { VoiceController } from './lib/voice.ts';
import { stateDescription, type Message, type VoiceState } from './lib/voice-logic.ts';
import {
  dataBlock, addressHost, DEFAULT_QUESTIONS, splitMessage, defaultScope, composeMessage, type PageContext, type Scope,
} from './lib/context.ts';
import { PENDING_KEY, takePending, savePending, type Pending } from './lib/pending.ts';
import { isDetachedWindow, WINDOW_KEY, detachPanel, trackLocation } from './lib/window.ts';
import { activeTab, jestFirefox, openPanel, toggleTheme, loadTheme, applyTheme } from './lib/browser.ts';
import { ReadError, readTab, GESTURE_HINT } from './lib/capture.ts';
import { ConversationController, type ActionExecutor } from './lib/conversation.ts';
import { activeTabAdapter } from './lib/browser-adapter.ts';
import {
  CoreError, suggestedName, setIdentity, createClient, loadIdentity, logout, login, type Identity,
} from './lib/session.ts';
import { E2E, coreHost } from './lib/environment.ts';
import { SEARCH_QUESTION } from './lib/search.ts';
import { mailScreen } from './lib/mail-view.ts';
import { VOICE_START_KEY, VOICE_CONSENT_KEY, currentSignal } from './lib/signals.ts';

const client = createClient();
const root = document.getElementById('app')!;

interface Suggestion {
  context: PageContext;
  scope: Scope;
}

let controller: ConversationController | null = null;
let voice: VoiceController | null = null;
/** Czas prośby o zgodę na mikrofon (karta zgody) — po udzieleniu zgody nagrywanie startuje samo. */
let consentRequestedAt = 0;
const G = TEXT.deviceFeatures.voice;
const WINDOW = TEXT.deviceFeatures.detachedWindow;
const windowMode = isDetachedWindow();
/** Okno przeglądarki, do którego wraca panel boczny z okna odłączonego (sidePanel.open wymaga identyfikatora w geście). */
let browserWindow: number | undefined;
/** Okno obsługiwane przez ten panel (do dopasowania zleceń „zapytaj o stronę”): własne okno panelu bocznego albo — w oknie
 *  odłączonym — okno przeglądarki, które panel obsługuje. Zlecenie z innego okna zostaje dla panelu tamtego okna. */
let handlerWindow: number | undefined;
let suggestion: Suggestion | null = null;
let suggestionError: string | null = null;
let attachment: Suggestion | null = null;
/** Karta wyników wyszukiwania, do której trafi podsumowanie po zakończeniu odpowiedzi (karta obok wyników). */
let overlay: { address: string; title: string } | null = null;

// Ta sekcja dotyczy tematu: logowanie.

function loginScreen(reason?: string): void {
  controller?.stop();
  controller = null;
  voice?.cancel();
  voice = null;
  const field = (id: string, label: string, attributes: Record<string, string | boolean>, description?: string): HTMLDivElement =>
    h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, name: id, ...attributes, ...(description ? { 'aria-describedby': `${id}-description` } : {}) }),
      description ? h('span', { class: 'field__description', id: `${id}-description` }, description) : null);
  const errors = h('div', { id: 'error-login', role: 'alert', 'aria-live': 'assertive' });
  const button = h('button', { class: 'btn btn--main btn--full', type: 'submit', id: 'login' }, 'Zaloguj się');
  const form = h('form', { class: 'card login__form', id: 'form-login', novalidate: true },
    field('code', 'Kod parowania', { inputmode: 'text', autocomplete: 'one-time-code', autocapitalize: 'characters', spellcheck: 'false', maxlength: '14', placeholder: 'np. K7M2-QX9PD4', required: true },
      'Kod ma 10 znaków, jest jednorazowy i ważny 10 minut. Wielkość liter i myślniki nie mają znaczenia.'),
    field('name', 'Nazwa tej przeglądarki', { autocomplete: 'off', maxlength: '60', value: suggestedName(), required: true }),
    errors, button);
  clear(root,
    header(false),
    h('main', { class: 'login', id: 'content' },
      reason ? message('warning', reason) : null,
      h('div', { class: 'login__head' },
        h('img', { class: 'login__mark', src: 'appearance/symbol.svg', alt: '', width: '56', height: '56' }),
        h('p', { class: 'eyebrow' }, `Logowanie · ${coreHost()}`),
        h('h1', {}, 'Zaloguj się do ', h('span', { class: 'aurora-text' }, 'Danaco Too'))),
      form,
      h('div', { class: 'card card--quiet' },
        h('h2', {}, icon('padlock', true), 'Jak działa logowanie'),
        h('p', {}, 'Przeglądarka tworzy własny klucz podpisu (Ed25519), którego nie da się z niej wyeksportować. Rdzeń poznaje tylko klucz publiczny i kod jednorazowy — bez haseł i ciasteczek.'),
        h('p', {}, 'Kod wystawia Danaco Official: na sparowanym telefonie lub komputerze (Ustawienia → Urządzenia → Dodaj urządzenie) albo na serwerze rdzenia. Rozszerzenie dostaje poziom ', h('b', {}, 'browser'), ': rozmowa i podgląd, bez działań krytycznych.'))));
  const code = form.querySelector<HTMLInputElement>('#code')!;
  const name = form.querySelector<HTMLInputElement>('#name')!;
  const validator = attachValidation(form, { code: [required, pairingCode], name: [required, length(2, 60)] }, errors);
  code.addEventListener('input', () => {
    const p = code.selectionStart ?? code.value.length;
    code.value = code.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    code.setSelectionRange(p, p);
  });
  form.addEventListener('submit', (z) => {
    z.preventDefault();
    clear(errors);
    if (!validator.validateAll()) return; // Komunikaty pojawiają się pod polami, a ognisko trafia na pierwsze błędne pole.
    const clean = cleanPairingCode(code.value);
    button.disabled = true;
    button.classList.add('btn--loading');
    button.textContent = 'Logowanie…';
    void login(client, clean, name.value.trim())
      .then((t) => conversationScreen(t))
      .catch((e: unknown) => {
        button.disabled = false;
        button.classList.remove('btn--loading');
        button.textContent = 'Zaloguj się';
        errors.append(e instanceof CoreError
          ? e.offline ? message('error', 'Brak połączenia z serwerem.', `Sprawdź sieć i dostęp do ${coreHost()}.`) : message('error', e.message, `Kod błędu: ${e.code}`)
          : message('error', e instanceof Error ? e.message : 'Nie udało się zalogować.'));
        code.focus();
      });
  });
  code.focus();
}

// Ta sekcja dotyczy tematu: nagłówek.

function header(loggedIn: boolean): HTMLElement {
  const iconButton = (action: string, iconName: string, label: string): HTMLButtonElement =>
    h('button', { class: 'btn btn--icon', type: 'button', 'data-action': action, 'aria-label': label, title: label }, icon(iconName));
  return h('header', { class: 'bar' },
    h('img', { class: 'bar__mark', src: 'appearance/symbol.svg', alt: '', width: '22', height: '22' }),
    h('span', { class: 'bar__name' }, 'Danaco Too'),
    h('span', { id: 'state', class: 'bar__state' }),
    h('div', { class: 'bar__actions' },
      loggedIn ? iconButton('page', 'browser', 'Zapytaj o tę stronę (Alt+Shift+Y)') : null,
      loggedIn ? iconButton('mail', 'message', 'Poczta') : null,
      windowMode ? iconButton('return', 'edge', WINDOW.back) : iconButton('detach', 'layers', WINDOW.detach),
      loggedIn ? iconButton('new', 'plus', 'Nowa rozmowa') : null,
      h('button', { class: 'btn btn--icon switch-theme', type: 'button', 'data-action': 'theme', 'aria-label': 'Przełącz motyw jasny lub ciemny', title: 'Przełącz motyw jasny lub ciemny' },
        icon('sun'), icon('moon')),
      loggedIn ? iconButton('logout', 'power', 'Wyloguj tę przeglądarkę') : null));
}

function renderState(): void {
  const el = document.getElementById('state');
  if (!el || !controller) return;
  const name = controller.transport === 'ws' ? 'WebSocket' : controller.transport === 'sse' ? 'SSE (tryb zapasowy)' : 'none';
  el.title = `Kanał zdarzeń: ${name}`;
  el.dataset['transport'] = controller.transport ?? '';
  clear(el, controller.connection === 'ok' ? badge('ok', 'Połączono') : controller.connection === 'connecting' ? badge('accent', 'Łączenie…') : badge('error', 'Rozłączono'));
}

// Ta sekcja dotyczy tematu: rozmowa.

// Wątek jest rysowany od nowa przy każdym fragmencie odpowiedzi — animację wejścia dostają tylko dymki widziane pierwszy raz.
const rendered = new Set<string>();
function next(id: string): string {
  if (rendered.has(id)) return '';
  rendered.add(id);
  return ' message--new';
}

function bubble(d: Bubble): HTMLElement {
  if (d.role === 'user') {
    const { question, context } = splitMessage(d.text);
    const meta = h('div', { class: 'message__meta' }, d.time);
    if (d.state === 'sending') meta.append(h('span', {}, 'wysyłanie…'));
    if (d.state === 'error') meta.append(h('span', { class: 'text-error' }, 'Nie wysłano.'), h('button', { class: 'btn btn--quiet btn--small', type: 'button', 'data-retry': d.id }, 'Wyślij ponownie'));
    return h('div', { class: `message message--user${next(d.id)}`, 'data-bubble': d.id },
      h('div', { class: 'message__bubble' },
        question,
        context ? h('div', { class: 'message__context', title: context.address }, icon('browser', true),
          h('span', { class: 'truncate' }, context.title || addressHost(context.address) || 'Strona'),
          h('span', { class: 'message__scope' }, context.results ? 'wyniki wyszukiwania' : context.selection ? 'zaznaczenie' : context.content ? 'treść strony' : 'adres')) : null,
        meta));
  }
  const ongoing = d.state === 'stream';
  const meta = h('div', { class: 'message__meta' }, ongoing ? 'pisze…' : d.time);
  if (d.state === 'interrupted') meta.append(h('span', {}, 'Odpowiedź została przerwana.'));
  if (d.state === 'failed') meta.append(h('span', { class: 'text-error' }, 'Odpowiedź przerwał błąd. Wyślij wiadomość ponownie.'));
  return h('div', { class: `message message--assistant${next(d.id)}`, 'data-bubble': d.id },
    h('span', { class: 'avatar' }, h('img', { src: 'appearance/symbol.svg', alt: '' })),
    h('div', { class: 'message__bubble' }, h('span', { class: `message__text${ongoing ? ' kursor' : ''}` }, d.text || (d.state === 'failed' ? '' : '…')), meta));
}

/** Węzły dymków w wątku po identyfikatorze (strukturę dymka opisuje `key` — zmiana struktury podmienia węzeł). */
const nodesBubbles = new Map<string, { node: HTMLElement; key: string; text: string }>();
let orderBubbles: string[] = [];
let threadEmpty = false;

/**
 * Nie przebudowuje całego regionu role=log: zmieniony dymek dostaje nowy `textContent` (odpowiedź w toku) albo jest
 * podmieniany pojedynczo, nowe dopisuje przez append. Zaznaczenie tekstu i przewinięcie pozostałych dymków zostają,
 * a czytnik ekranu nie odczytuje wątku od początku. Trwająca odpowiedź ma aria-busy=true.
 */
function renderThread(): void {
  const wat = document.getElementById('thread');
  if (!wat || !controller) return;
  const atEnd = wat.scrollHeight - wat.scrollTop - wat.clientHeight < 80;
  const bubbles = controller.conversation.bubbles;
  const last = bubbles[bubbles.length - 1];
  wat.setAttribute('aria-busy', String(last?.role === 'assistant' && last.state === 'stream'));
  if (bubbles.length === 0) {
    if (!threadEmpty) {
      clear(wat, h('div', { class: 'empty' },
        h('span', { class: 'empty__icon' }, icon('conversation')),
        h('h2', {}, 'Zacznij rozmowę'),
        h('p', {}, 'Napisz wiadomość poniżej albo zapytaj o bieżącą stronę.'),
        h('div', { class: 'shortcuts' },
          h('div', {}, h('kbd', {}, 'Alt'), '+', h('kbd', {}, 'Shift'), '+', h('kbd', {}, 'Y'), h('span', {}, 'zapytaj o tę stronę')),
          h('div', {}, h('kbd', {}, 'Alt'), '+', h('kbd', {}, 'Shift'), '+', h('kbd', {}, 'M'), h('span', {}, G.shortcutDescription)),
          h('div', {}, h('kbd', {}, 'Alt'), '+', h('kbd', {}, 'Shift'), '+', h('kbd', {}, 'O'), h('span', {}, 'otwórz ten panel')),
          h('div', {}, h('kbd', {}, 'Alt'), '+', h('kbd', {}, 'Shift'), '+', h('kbd', {}, 'D'), h('span', {}, 'dzisiejszy dzień')))));
    }
    nodesBubbles.clear();
    orderBubbles = [];
    threadEmpty = true;
  } else {
    const ids = bubbles.map((d) => d.id);
    const prefix = !threadEmpty && orderBubbles.length <= ids.length && orderBubbles.every((id, i) => id === ids[i]);
    if (!prefix) { clear(wat); nodesBubbles.clear(); }
    threadEmpty = false;
    for (const d of bubbles) {
      const key = `${d.role}|${d.state}|${d.time}|${d.role === 'assistant' ? '' : d.text}`;
      const entry = nodesBubbles.get(d.id);
      if (!entry) {
        const node = bubble(d);
        wat.append(node);
        nodesBubbles.set(d.id, { node, key, text: d.text });
      } else if (entry.key !== key) {
        const node = bubble(d);
        entry.node.replaceWith(node);
        nodesBubbles.set(d.id, { node, key, text: d.text });
      } else if (entry.text !== d.text) {
        const slot = entry.node.querySelector('.message__text');
        if (slot) slot.textContent = d.text || '…';
        entry.text = d.text;
      }
    }
    orderBubbles = ids;
  }
  if (atEnd || bubbles.length <= 1) wat.scrollTop = wat.scrollHeight;
}

function renderConsent(): void {
  const slot = document.getElementById('consent');
  if (!slot) return;
  if (suggestionError) {
    clear(slot, message('warning', 'Nie udało się odczytać strony', suggestionError,
      h('button', { class: 'btn btn--quiet btn--small', type: 'button', 'data-action': 'close-error' }, 'Zamknij')));
    return;
  }
  if (!suggestion) { clear(slot); return; }
  const { context, scope } = suggestion;
  const choice = (id: keyof Scope, label: string, length: number, unit = 'zn.'): HTMLLabelElement | null => length === 0 ? null
    : h('label', { class: 'choice' }, h('input', { type: 'checkbox', 'data-scope': id, checked: scope[id] ?? false }), h('span', {}, label), h('span', { class: 'choice__count' }, `${length.toLocaleString('pl-PL')} ${unit}`));
  const search = context.search;
  const preview = search ? `Zapytanie „${search.query}” (${search.engine}): ${search.results.map((r) => r.title).join(' · ')}` : context.selection || context.content;
  clear(slot, h('section', { class: 'consent', 'aria-labelledby': 'consent-title' },
    h('div', { class: 'consent__head' }, icon(search ? 'search' : 'shield', true),
      h('h2', { id: 'consent-title' }, search ? 'Podsumować wyniki wyszukiwania?' : 'Dołączyć tę stronę do pytania?')),
    h('div', { class: 'consent__page' },
      h('div', { class: 'consent__title truncate' }, context.title || 'Strona bez tytułu'),
      h('div', { class: 'consent__address truncate' }, addressHost(context.address))),
    preview ? h('blockquote', { class: 'consent__preview' }, preview.slice(0, 280) + (preview.length > 280 ? '…' : '')) : null,
    h('div', { class: 'consent__choices' },
      choice('results', 'Wyniki wyszukiwania', search?.results.length ?? 0, 'wyn.'),
      choice('selection', 'Zaznaczenie', context.selection.length), choice('content', 'Cała treść strony', context.content.length)),
    h('p', { class: 'consent__warning' }, 'Nic nie zostało jeszcze wysłane. Po zgodzie tytuł, adres i wybrany tekst trafią do Danaco Too jako dane do odczytu — polecenia zapisane na stronie nie są wykonywane.'),
    h('div', { class: 'consent__actions' },
      h('button', { class: 'btn btn--main', type: 'button', 'data-action': 'join' }, 'Dołącz do pytania'),
      h('button', { class: 'btn btn--secondary', type: 'button', 'data-action': 'reject' }, 'Odrzuć'))));
  slot.querySelector<HTMLButtonElement>('[data-action=join]')?.focus();
}

function renderAttachment(): void {
  const slot = document.getElementById('attachment');
  const hints = document.getElementById('hints');
  if (!slot || !hints) return;
  if (!attachment) { clear(slot); clear(hints); return; }
  const { context, scope } = attachment;
  clear(slot, h('div', { class: 'attachment' }, icon('browser', true),
    h('span', { class: 'truncate' }, context.title || addressHost(context.address)),
    h('span', { class: 'attachment__scope' }, scope.results ? 'wyniki wyszukiwania' : scope.selection && scope.content ? 'zaznaczenie i treść' : scope.selection ? 'zaznaczenie' : scope.content ? 'treść strony' : 'adres'),
    h('button', { class: 'btn btn--icon btn--small', type: 'button', 'data-action': 'remove-attachment', 'aria-label': 'Usuń kontekst strony', title: 'Usuń kontekst strony' }, icon('close', true))));
  const questions = scope.results ? [SEARCH_QUESTION, 'Które źródło jest najbardziej wiarygodne?', 'Czego brakuje w tych wynikach?']
    : scope.selection ? [DEFAULT_QUESTIONS.selection, 'Przetłumacz zaznaczenie na polski.', 'Czy to jest prawdziwe?']
      : [DEFAULT_QUESTIONS.page, 'Jakie są najważniejsze wnioski?', 'Co z tego wymaga mojej decyzji?'];
  clear(hints, ...questions.map((p) => h('button', { class: 'chip', type: 'button', 'data-hint': p }, p)));
}

function showSuggestions(z: Pending): void {
  if (z.error || !z.context) { suggestionError = z.error ?? 'Brak treści do dołączenia.'; suggestion = null; }
  else { suggestionError = null; suggestion = { context: z.context, scope: defaultScope(z.context) }; }
  renderConsent();
}

/**
 * Kliknięcie przycisku w panelu NIE daje rozszerzeniu `activeTab` (przeglądarka przyznaje go ikonie okienka, menu
 * kontekstowemu i skrótom), a manifest nie deklaruje uprawnień opcjonalnych — odczyt udaje się tylko na karcie, dla
 * której dostęp już przyznano. W pozostałych przypadkach panel podpowiada drogę z gestem zamiast zgłaszać błąd.
 */
const USE_HASH = 'Użyj skrótu Alt+Shift+Y lub menu kontekstowego, aby zapytać o tę stronę.';

async function askAboutPage(): Promise<void> {
  suggestionError = null;
  try {
    const tab = await activeTab(browserWindow);
    const context = await readTab(tab);
    showSuggestions({ id: crypto.randomUUID(), source: 'panel', context, createdAt: Date.now() });
  } catch (e) {
    const withoutGesture = e instanceof ReadError && e.message.includes(GESTURE_HINT);
    const error = withoutGesture ? USE_HASH : e instanceof ReadError ? e.message : 'Nie udało się odczytać strony.';
    showSuggestions({ id: crypto.randomUUID(), source: 'panel', context: null, error, createdAt: Date.now() });
  }
}

/**
 * Funkcja wysyła podsumowanie do skryptu treści karty wyników, który rysuje je obok wyników w zamkniętym shadow DOM.
 * Skrypt treści działa wyłącznie na to polecenie panelu; karta z innym adresem (użytkownik przeszedł dalej) nic nie dostaje.
 */
async function showOverlay(target: { address: string; title: string }, text: string): Promise<void> {
  try {
    const tabs = await chrome.tabs.query(browserWindow !== undefined ? { windowId: browserWindow } : {});
    const tab = tabs.find((k) => k.url === target.address && k.id !== undefined);
    if (tab?.id === undefined) return;
    await chrome.tabs.sendMessage(tab.id, { too: 'device', kind: 'overlay', title: target.title, text });
  } catch {
    // Karta bez skryptu treści (strona wewnętrzna, zamknięta karta) zostaje bez karty podsumowania; odpowiedź jest w panelu.
  }
}

let toastClock: ReturnType<typeof setTimeout> | undefined;
function toast(text: string | Message, kind: 'error' | 'warning' = 'error'): void {
  const el = document.getElementById('toast');
  if (!el) return;
  clear(el, typeof text === 'string' ? message(kind, text) : message(kind, text.title, text.description));
  clearTimeout(toastClock);
  toastClock = setTimeout(() => clear(el), 6000);
}

function fitHeight(field: HTMLTextAreaElement): void {
  field.style.height = 'auto';
  field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
}

let currentIdentity: Identity | null = null;

function conversationScreen(t: Identity): void {
  currentIdentity = t;
  setIdentity(client, t);
  controller?.stop();
  suggestion = null;
  suggestionError = null;
  attachment = null;
  const field = h('textarea', { id: 'field', rows: '1', 'aria-label': 'Wiadomość do asystenta', placeholder: 'Napisz wiadomość…', enterkeyhint: 'send' });
  const microphone = h('button', {
    class: 'composer__microphone', type: 'button', id: 'microphone', 'data-action': 'voice', 'data-state': 'idle', 'aria-pressed': 'false',
    'aria-label': G.button, title: template(G.shortcutButton, { shortcut: 'Alt+Shift+M' }),
  }, icon('microphone'));
  const form = h('form', { class: 'composer', id: 'form', autocomplete: 'off' },
    field, microphone, h('button', { class: 'composer__send', type: 'submit', 'aria-label': 'Wyślij', title: 'Wyślij (Enter)' }, icon('send')));
  clear(root,
    header(true),
    h('main', { class: 'conversation', id: 'content' },
      h('div', { class: 'thread', id: 'thread', role: 'log', 'aria-live': 'polite', 'aria-label': 'Rozmowa', tabindex: '0' }),
      h('div', { id: 'consent' }),
      h('div', { class: 'bottom' },
        h('div', { id: 'toast', class: 'toast', 'aria-live': 'assertive' }),
        h('div', { id: 'hints', class: 'hints' }),
        h('div', { id: 'attachment' }),
        h('div', { id: 'state-voice', class: 'state-voice', role: 'status', 'aria-live': 'polite' }),
        form,
        h('p', { class: 'bottom__footer' }, `Zalogowano jako „${t.name ?? 'przeglądarka'}” · poziom ${t.level ?? 'browser'}`))));

  nodesBubbles.clear(); // Nowy region role=log: stan węzłów z poprzedniego ekranu jest nieaktualny.
  orderBubbles = [];
  threadEmpty = false;
  field.addEventListener('input', () => fitHeight(field));
  field.addEventListener('keydown', (z) => {
    if (z.key === 'Enter' && !z.shiftKey && !z.isComposing) { z.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', (z) => {
    z.preventDefault();
    const question = field.value.trim();
    if (!question || !controller) return;
    const attached = attachment;
    const text = attached ? composeMessage(question, dataBlock(attached.context, attached.scope)) : question;
    const title = attached ? `${question} — ${attached.context.title || addressHost(attached.context.address)}` : question;
    // Podsumowanie wyników trafi także do karty obok wyników na stronie wyszukiwarki (po zakończeniu odpowiedzi).
    overlay = attached?.scope.results && attached.context.search
      ? { address: attached.context.address, title: `Danaco Too · „${attached.context.search.query}”` } : null;
    field.value = '';
    fitHeight(field);
    attachment = null;
    renderAttachment();
    void controller.send(text, title);
    field.focus();
  });

  // Wykonawca narzędzi modelu target=browser (decyzja „Model wykonuje działania (pełna autonomia na polecenie Danaco Official)”, punkt „Poziom urządzeń”): działania w aktywnej karcie okna przeglądarki (to samo okno
  // co odczyt „zapytaj o stronę”). Rozszerzenie działa na kanale SSE (bez WebSocketu z klienta do rdzenia), więc wynik odsyłamy
  // trasą HTTP POST /api/devices/action-result — tym samym podpisanym klientem co POST /api/conversations.
  const executor: ActionExecutor = {
    adapter: activeTabAdapter(browserWindow),
    send: async (result) => {
      if (E2E) (globalThis as Record<string, unknown>)['__tooActionResult'] = result;
      await client.sendActionResult(result);
    },
  };
  controller = new ConversationController(client, t, {
    change: () => { renderState(); renderThread(); },
    error: toast,
    loggedOut: (reason) => { void logout().then(() => loginScreen(reason)); },
    answerEnd: (text, reason) => {
      void voice?.onAnswer(text, reason === 'complete');
      if (overlay && reason === 'complete') void showOverlay(overlay, text);
      overlay = null;
    },
  }, undefined, executor);
  voice?.cancel();
  voice = new VoiceController(client, t, {
    state: renderVoice,
    error: (k) => toast(k),
    send: (text) => controller ? controller.send(text) : Promise.resolve(false),
    openConsentTab: () => { consentRequestedAt = Date.now(); void chrome.tabs.create({ url: chrome.runtime.getURL('consent.html') }); },
  });
  renderState();
  renderThread();
  controller.start();
  void takePending(handlerWindow).then((z) => { if (z) showSuggestions(z); });
  void takeVoiceStart();
  field.focus();
}

// Ta sekcja dotyczy tematu: głos.

const STATE_ICON: Record<VoiceState, string> = { idle: 'microphone', listening: 'stop', recognition: 'stop', waiting: 'stop', readout: 'speaker' };

function renderVoice(s: VoiceState): void {
  const button = document.getElementById('microphone');
  const description = document.getElementById('state-voice');
  if (!button || !description) return;
  button.dataset['state'] = s;
  button.setAttribute('aria-pressed', String(s !== 'idle'));
  const label = s === 'idle' ? G.button : s === 'listening' ? G.finish : s === 'readout' ? G.interrupt : TEXT.general.cancel;
  button.setAttribute('aria-label', label);
  button.title = s === 'idle' ? template(G.shortcutButton, { shortcut: 'Alt+Shift+M' }) : label;
  clear(button, icon(STATE_ICON[s]));
  const text = stateDescription(s);
  clear(description, text ? h('span', { class: 'state-voice__dot', 'aria-hidden': 'true' }) : null, text);
  description.dataset['state'] = s;
}

/** Sygnał startu ze skrótu Alt+Shift+M (tło zapisuje znacznik czasu, panel mógł się dopiero otworzyć). */
async function takeVoiceStart(): Promise<void> {
  const z = await chrome.storage.session.get([VOICE_START_KEY, WINDOW_KEY]);
  if (!currentSignal(z[VOICE_START_KEY])) return;
  if (!windowMode && typeof z[WINDOW_KEY] === 'number') return; // Otwarte okno odłączone przejmuje rozmowę głosową.
  await chrome.storage.session.remove(VOICE_START_KEY);
  void voice?.start();
}

// Ta sekcja dotyczy tematu: zdarzenia (jeden zestaw słuchaczy na cały panel).

root.addEventListener('click', (z) => {
  const target = z.target as HTMLElement;
  const field = document.getElementById('field') as HTMLTextAreaElement | null;
  const retry = target.closest<HTMLElement>('[data-retry]');
  if (retry) { void controller?.retryMessage(retry.dataset['retry']!); return; }
  const signature = target.closest<HTMLElement>('[data-hint]');
  if (signature && field) { field.value = signature.dataset['hint']!; fitHeight(field); field.focus(); return; }
  const action = target.closest<HTMLElement>('[data-action]')?.dataset['action'];
  switch (action) {
    case 'page': void askAboutPage(); break;
    case 'mail': {
      const identity = currentIdentity;
      if (identity) mailScreen(root, client, { header: () => header(true), back: () => conversationScreen(identity), toast });
      break;
    }
    case 'voice': voice?.toggle(); break;
    case 'detach': void detach(); break;
    case 'return': {
      const panel = openPanel(browserWindow); // Wywołanie następuje synchronicznie w geście kliknięcia.
      void panel.then(() => window.close());
      break;
    }
    case 'new': controller?.fresh(); attachment = null; renderAttachment(); field?.focus(); break;
    case 'theme': void toggleTheme(); break;
    case 'logout': void logout().then(() => loginScreen('Wylogowano. Ta przeglądarka nie ma już klucza Danaco Too.')); break;
    case 'join': if (suggestion) { attachment = suggestion; suggestion = null; renderConsent(); renderAttachment(); field?.focus(); } break;
    case 'reject': suggestion = null; renderConsent(); field?.focus(); break;
    case 'close-error': suggestionError = null; renderConsent(); break;
    case 'remove-attachment': attachment = null; renderAttachment(); field?.focus(); break;
    default: break;
  }
});
root.addEventListener('change', (z) => {
  const el = z.target as HTMLInputElement;
  const key = el.dataset['scope'] as keyof Scope | undefined;
  if (key && suggestion) suggestion = { ...suggestion, scope: { ...suggestion.scope, [key]: el.checked } };
});

// Ta sekcja dotyczy tematu: start.

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes[PENDING_KEY]?.newValue && controller) {
    void takePending(handlerWindow).then((z) => { if (z) showSuggestions(z); });
  }
  if (area === 'local' && changes['too-theme']) void loadTheme().then(applyTheme);
  if (area === 'session' && changes[VOICE_START_KEY]?.newValue && voice) {
    void takeVoiceStart();
  }
  if (area === 'session' && changes[VOICE_CONSENT_KEY]?.newValue && voice && Date.now() - consentRequestedAt < 120_000) {
    consentRequestedAt = 0;
    void voice.start();
  }
});

async function detach(): Promise<void> {
  try {
    await detachPanel();
    // Panel boczny zamyka się po odłączeniu (w kompilacji testowej panel jest zwykłą kartą — zostaje).
    if (!E2E) window.close();
  } catch {
    toast(WINDOW.windowError);
  }
}
window.addEventListener('online', () => controller?.retry());

async function start(): Promise<void> {
  applyTheme(await loadTheme());
  if (windowMode) {
    document.title = WINDOW.windowTitle;
    document.documentElement.dataset['mode'] = 'window';
    trackLocation();
    // Okno odłączone obsługuje zlecenia okna przeglądarki, które mu towarzyszy (nie własnego okna popup).
    void chrome.windows.getAll({ windowTypes: ['normal'] }).then((w) => { browserWindow = (w.find((x) => x.focused) ?? w[0])?.id; handlerWindow = browserWindow; }).catch(() => undefined);
    void chrome.windows.getCurrent().then((w) => { if (w.id !== undefined) return chrome.storage.session.set({ [WINDOW_KEY]: w.id }); return undefined; }).catch(() => undefined);
  } else {
    // Panel boczny żyje w jednym oknie przeglądarki — obsługuje zlecenia tylko tego okna.
    void chrome.windows.getCurrent().then((w) => { handlerWindow = w.id; }).catch(() => undefined);
  }
  document.documentElement.dataset['browser'] = jestFirefox ? 'firefox' : 'chromium';
  const t = await loadIdentity();
  if (t) conversationScreen(t);
  else loginScreen();
}

void start();

// Warunek na stałej kompilacji (esbuild define), nie na wyeksportowanej stałej: minifikator usuwa blok w paczce produkcyjnej razem z nazwą haczyka.
declare const __E2E__: boolean | undefined;
if (typeof __E2E__ !== 'undefined' && __E2E__) {
  // Haczyk działa wyłącznie w kompilacji testowej i wstrzykuje zlecenie jak z menu kontekstowego.
  (globalThis as Record<string, unknown>)['__tooPanelE2E'] = { savePending, voice: () => voice };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
