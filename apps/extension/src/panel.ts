// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Panel boczny Danaco Too: logowanie (parowanie kodem jednorazowym), rozmowa na żywo (WebSocket /ws, zapas SSE),
// „zapytaj o tę stronę” z kartą zgody — treść strony opuszcza przeglądarkę dopiero po kliknięciu „Dołącz do pytania”.
import type { Bubble } from '../../web/src/core/conversation.ts';
import { cleanPairingCode, length, pairingCode, attachValidation, setFieldClasses, required } from '../../web/src/ui/validation.ts';

// Walidacja pól z komunikatami z contracts/schemas/text-pl.json (TEKST.walidacja) na klasach pól rozszerzenia.
setFieldClasses({ field: 'pole', message: 'pole__opis', error: 'pole--blad' });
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
import { VOICE_START_KEY, VOICE_CONSENT_KEY, currentSignal } from './lib/signals.ts';

const client = createClient();
const root = document.getElementById('aplikacja')!;

interface Suggestion {
  context: PageContext;
  scope: Scope;
}

let controller: ConversationController | null = null;
let voice: VoiceController | null = null;
/** Czas prośby o zgodę na mikrofon (karta zgody) — po udzieleniu zgody nagrywanie startuje samo. */
let requestOConsent = 0;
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

// ---------------------------------------------------------------- logowanie

function loginScreen(reason?: string): void {
  controller?.stop();
  controller = null;
  voice?.cancel();
  voice = null;
  const field = (id: string, label: string, attributes: Record<string, string | boolean>, description?: string): HTMLDivElement =>
    h('div', { class: 'pole' }, h('label', { for: id }, label), h('input', { id, name: id, ...attributes, ...(description ? { 'aria-describedby': `${id}-opis` } : {}) }),
      description ? h('span', { class: 'pole__opis', id: `${id}-opis` }, description) : null);
  const errors = h('div', { id: 'blad-logowania', role: 'alert', 'aria-live': 'assertive' });
  const button = h('button', { class: 'btn btn--glowny btn--pelny', type: 'submit', id: 'zaloguj' }, 'Zaloguj się');
  const form = h('form', { class: 'karta logowanie__formularz', id: 'formularz-logowania', novalidate: true },
    field('kod', 'Kod parowania', { inputmode: 'text', autocomplete: 'one-time-code', autocapitalize: 'characters', spellcheck: 'false', maxlength: '14', placeholder: 'np. K7M2-QX9PD4', required: true },
      'Kod ma 10 znaków, jest jednorazowy i ważny 10 minut. Wielkość liter i myślniki nie mają znaczenia.'),
    field('nazwa', 'Nazwa tej przeglądarki', { autocomplete: 'off', maxlength: '60', value: suggestedName(), required: true }),
    errors, button);
  clear(root,
    header(false),
    h('main', { class: 'logowanie', id: 'tresc' },
      reason ? message('uwaga', reason) : null,
      h('div', { class: 'logowanie__glowa' },
        h('img', { class: 'logowanie__znak', src: 'appearance/symbol.svg', alt: '', width: '56', height: '56' }),
        h('p', { class: 'nadtytul' }, `Logowanie · ${coreHost()}`),
        h('h1', {}, 'Zaloguj się do ', h('span', { class: 'zorza-tekst' }, 'Danaco Too'))),
      form,
      h('div', { class: 'karta karta--cicha' },
        h('h2', {}, icon('klodka', true), 'Jak działa logowanie'),
        h('p', {}, 'Przeglądarka tworzy własny klucz podpisu (Ed25519), którego nie da się z niej wyeksportować. Rdzeń poznaje tylko klucz publiczny i kod jednorazowy — bez haseł i ciasteczek.'),
        h('p', {}, 'Kod wystawia Danaco Official: na sparowanym telefonie lub komputerze (Ustawienia → Urządzenia → Dodaj urządzenie) albo na serwerze rdzenia. Rozszerzenie dostaje poziom ', h('b', {}, 'browser'), ': rozmowa i podgląd, bez działań krytycznych.'))));
  const code = form.querySelector<HTMLInputElement>('#kod')!;
  const name = form.querySelector<HTMLInputElement>('#nazwa')!;
  const validator = attachValidation(form, { code: [required, pairingCode], name: [required, length(2, 60)] }, errors);
  code.addEventListener('input', () => {
    const p = code.selectionStart ?? code.value.length;
    code.value = code.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    code.setSelectionRange(p, p);
  });
  form.addEventListener('submit', (z) => {
    z.preventDefault();
    clear(errors);
    if (!validator.validateAll()) return; // komunikaty pod polami, ognisko na pierwszym błędnym polu
    const clean = cleanPairingCode(code.value);
    button.disabled = true;
    button.classList.add('btn--laduje');
    button.textContent = 'Logowanie…';
    void login(client, clean, name.value.trim())
      .then((t) => conversationScreen(t))
      .catch((e: unknown) => {
        button.disabled = false;
        button.classList.remove('btn--laduje');
        button.textContent = 'Zaloguj się';
        errors.append(e instanceof CoreError
          ? e.offline ? message('blad', 'Brak połączenia z serwerem.', `Sprawdź sieć i dostęp do ${coreHost()}.`) : message('blad', e.message, `Kod błędu: ${e.code}`)
          : message('blad', e instanceof Error ? e.message : 'Nie udało się zalogować.'));
        code.focus();
      });
  });
  code.focus();
}

// ---------------------------------------------------------------- nagłówek

function header(loggedIn: boolean): HTMLElement {
  const iconButton = (action: string, iconName: string, label: string): HTMLButtonElement =>
    h('button', { class: 'btn btn--ikona', type: 'button', 'data-akcja': action, 'aria-label': label, title: label }, icon(iconName));
  return h('header', { class: 'belka' },
    h('img', { class: 'belka__znak', src: 'appearance/symbol.svg', alt: '', width: '22', height: '22' }),
    h('span', { class: 'belka__nazwa' }, 'Danaco Too'),
    h('span', { id: 'stan', class: 'belka__stan' }),
    h('div', { class: 'belka__akcje' },
      loggedIn ? iconButton('strona', 'przegladarka', 'Zapytaj o tę stronę (Alt+Shift+Y)') : null,
      windowMode ? iconButton('wroc', 'krawedz', WINDOW.back) : iconButton('odlacz', 'warstwy', WINDOW.detach),
      loggedIn ? iconButton('nowa', 'plus', 'Nowa rozmowa') : null,
      h('button', { class: 'btn btn--ikona przelacznik-motywu', type: 'button', 'data-akcja': 'motyw', 'aria-label': 'Przełącz motyw jasny lub ciemny', title: 'Przełącz motyw jasny lub ciemny' },
        icon('slonce'), icon('ksiezyc')),
      loggedIn ? iconButton('wyloguj', 'moc', 'Wyloguj tę przeglądarkę') : null));
}

function renderState(): void {
  const el = document.getElementById('stan');
  if (!el || !controller) return;
  const name = controller.transport === 'ws' ? 'WebSocket' : controller.transport === 'sse' ? 'SSE (tryb zapasowy)' : 'brak';
  el.title = `Kanał zdarzeń: ${name}`;
  el.dataset['transport'] = controller.transport ?? '';
  clear(el, controller.connection === 'ok' ? badge('ok', 'Połączono') : controller.connection === 'laczenie' ? badge('akcent', 'Łączenie…') : badge('blad', 'Rozłączono'));
}

// ---------------------------------------------------------------- rozmowa

// Wątek jest rysowany od nowa przy każdym fragmencie odpowiedzi — animację wejścia dostają tylko dymki widziane pierwszy raz.
const rendered = new Set<string>();
function next(id: string): string {
  if (rendered.has(id)) return '';
  rendered.add(id);
  return ' wiad--nowa';
}

function bubble(d: Bubble): HTMLElement {
  if (d.role === 'user') {
    const { question, context } = splitMessage(d.text);
    const meta = h('div', { class: 'wiad__meta' }, d.time);
    if (d.state === 'wysylanie') meta.append(h('span', {}, 'wysyłanie…'));
    if (d.state === 'blad') meta.append(h('span', { class: 'tekst-blad' }, 'Nie wysłano.'), h('button', { class: 'btn btn--cichy btn--maly', type: 'button', 'data-ponow': d.id }, 'Wyślij ponownie'));
    return h('div', { class: `wiad wiad--uz${next(d.id)}`, 'data-dymek': d.id },
      h('div', { class: 'wiad__dymek' },
        question,
        context ? h('div', { class: 'wiad__kontekst', title: context.address }, icon('przegladarka', true),
          h('span', { class: 'ucinaj' }, context.title || addressHost(context.address) || 'Strona'),
          h('span', { class: 'wiad__zakres' }, context.selection ? 'zaznaczenie' : context.content ? 'treść strony' : 'adres')) : null,
        meta));
  }
  const ongoing = d.state === 'strumien';
  const meta = h('div', { class: 'wiad__meta' }, ongoing ? 'pisze…' : d.time);
  if (d.state === 'interrupted') meta.append(h('span', {}, 'Odpowiedź została przerwana.'));
  if (d.state === 'failed') meta.append(h('span', { class: 'tekst-blad' }, 'Odpowiedź przerwał błąd. Wyślij wiadomość ponownie.'));
  return h('div', { class: `wiad wiad--as${next(d.id)}`, 'data-dymek': d.id },
    h('span', { class: 'awatar' }, h('img', { src: 'appearance/symbol.svg', alt: '' })),
    h('div', { class: 'wiad__dymek' }, h('span', { class: `wiad__tekst${ongoing ? ' kursor' : ''}` }, d.text || (d.state === 'failed' ? '' : '…')), meta));
}

/** Węzły dymków w wątku po identyfikatorze (strukturę dymka opisuje `klucz` — zmiana struktury podmienia węzeł). */
const nodesBubbles = new Map<string, { node: HTMLElement; key: string; text: string }>();
let orderBubbles: string[] = [];
let threadEmpty = false;

/**
 * Nie przebudowuje całego regionu role=log: zmieniony dymek dostaje nowy `textContent` (odpowiedź w toku) albo jest
 * podmieniany pojedynczo, nowe dopisuje przez append. Zaznaczenie tekstu i przewinięcie pozostałych dymków zostają,
 * a czytnik ekranu nie odczytuje wątku od początku. Trwająca odpowiedź ma aria-busy=true.
 */
function renderThread(): void {
  const wat = document.getElementById('watek');
  if (!wat || !controller) return;
  const atEnd = wat.scrollHeight - wat.scrollTop - wat.clientHeight < 80;
  const bubbles = controller.conversation.bubbles;
  const last = bubbles[bubbles.length - 1];
  wat.setAttribute('aria-busy', String(last?.role === 'assistant' && last.state === 'strumien'));
  if (bubbles.length === 0) {
    if (!threadEmpty) {
      clear(wat, h('div', { class: 'pusty' },
        h('span', { class: 'pusty__ikona' }, icon('rozmowa')),
        h('h2', {}, 'Zacznij rozmowę'),
        h('p', {}, 'Napisz wiadomość poniżej albo zapytaj o bieżącą stronę.'),
        h('div', { class: 'skroty' },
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
        const slot = entry.node.querySelector('.wiad__tekst');
        if (slot) slot.textContent = d.text || '…';
        entry.text = d.text;
      }
    }
    orderBubbles = ids;
  }
  if (atEnd || bubbles.length <= 1) wat.scrollTop = wat.scrollHeight;
}

function renderConsent(): void {
  const slot = document.getElementById('zgoda');
  if (!slot) return;
  if (suggestionError) {
    clear(slot, message('uwaga', 'Nie udało się odczytać strony', suggestionError,
      h('button', { class: 'btn btn--cichy btn--maly', type: 'button', 'data-akcja': 'zamknij-blad' }, 'Zamknij')));
    return;
  }
  if (!suggestion) { clear(slot); return; }
  const { context, scope } = suggestion;
  const choice = (id: keyof Scope, label: string, length: number): HTMLLabelElement | null => length === 0 ? null
    : h('label', { class: 'wybor' }, h('input', { type: 'checkbox', 'data-zakres': id, checked: scope[id] }), h('span', {}, label), h('span', { class: 'wybor__ile' }, `${length.toLocaleString('pl-PL')} zn.`));
  const preview = context.selection || context.content;
  clear(slot, h('section', { class: 'zgoda', 'aria-labelledby': 'zgoda-tytul' },
    h('div', { class: 'zgoda__glowa' }, icon('tarcza', true), h('h2', { id: 'zgoda-tytul' }, 'Dołączyć tę stronę do pytania?')),
    h('div', { class: 'zgoda__strona' },
      h('div', { class: 'zgoda__tytul ucinaj' }, context.title || 'Strona bez tytułu'),
      h('div', { class: 'zgoda__adres ucinaj' }, addressHost(context.address))),
    preview ? h('blockquote', { class: 'zgoda__podglad' }, preview.slice(0, 280) + (preview.length > 280 ? '…' : '')) : null,
    h('div', { class: 'zgoda__wybory' }, choice('zaznaczenie', 'Zaznaczenie', context.selection.length), choice('tresc', 'Cała treść strony', context.content.length)),
    h('p', { class: 'zgoda__uwaga' }, 'Nic nie zostało jeszcze wysłane. Po zgodzie tytuł, adres i wybrany tekst trafią do Danaco Too jako dane do odczytu — polecenia zapisane na stronie nie są wykonywane.'),
    h('div', { class: 'zgoda__akcje' },
      h('button', { class: 'btn btn--glowny', type: 'button', 'data-akcja': 'dolacz' }, 'Dołącz do pytania'),
      h('button', { class: 'btn btn--wtorny', type: 'button', 'data-akcja': 'odrzuc' }, 'Odrzuć'))));
  slot.querySelector<HTMLButtonElement>('[data-akcja=dolacz]')?.focus();
}

function renderAttachment(): void {
  const slot = document.getElementById('zalacznik');
  const hints = document.getElementById('podpowiedzi');
  if (!slot || !hints) return;
  if (!attachment) { clear(slot); clear(hints); return; }
  const { context, scope } = attachment;
  clear(slot, h('div', { class: 'zalacznik' }, icon('przegladarka', true),
    h('span', { class: 'ucinaj' }, context.title || addressHost(context.address)),
    h('span', { class: 'zalacznik__zakres' }, scope.selection && scope.content ? 'zaznaczenie i treść' : scope.selection ? 'zaznaczenie' : scope.content ? 'treść strony' : 'adres'),
    h('button', { class: 'btn btn--ikona btn--maly', type: 'button', 'data-akcja': 'usun-zalacznik', 'aria-label': 'Usuń kontekst strony', title: 'Usuń kontekst strony' }, icon('zamknij', true))));
  const questions = scope.selection ? [DEFAULT_QUESTIONS.selection, 'Przetłumacz zaznaczenie na polski.', 'Czy to jest prawdziwe?'] : [DEFAULT_QUESTIONS.page, 'Jakie są najważniejsze wnioski?', 'Co z tego wymaga mojej decyzji?'];
  clear(hints, ...questions.map((p) => h('button', { class: 'chip', type: 'button', 'data-podpowiedz': p }, p)));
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

let toastClock: ReturnType<typeof setTimeout> | undefined;
function toast(text: string | Message, kind: 'blad' | 'uwaga' = 'blad'): void {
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

function conversationScreen(t: Identity): void {
  setIdentity(client, t);
  controller?.stop();
  suggestion = null;
  suggestionError = null;
  attachment = null;
  const field = h('textarea', { id: 'pole', rows: '1', 'aria-label': 'Wiadomość do asystenta', placeholder: 'Napisz wiadomość…', enterkeyhint: 'send' });
  const microphone = h('button', {
    class: 'kompozytor__mikrofon', type: 'button', id: 'mikrofon', 'data-akcja': 'glos', 'data-stan': 'bezczynny', 'aria-pressed': 'false',
    'aria-label': G.button, title: template(G.shortcutButton, { hash: 'Alt+Shift+M' }),
  }, icon('mikrofon'));
  const form = h('form', { class: 'kompozytor', id: 'formularz', autocomplete: 'off' },
    field, microphone, h('button', { class: 'kompozytor__wyslij', type: 'submit', 'aria-label': 'Wyślij', title: 'Wyślij (Enter)' }, icon('wyslij')));
  clear(root,
    header(true),
    h('main', { class: 'rozmowa', id: 'tresc' },
      h('div', { class: 'watek', id: 'watek', role: 'log', 'aria-live': 'polite', 'aria-label': 'Rozmowa', tabindex: '0' }),
      h('div', { id: 'zgoda' }),
      h('div', { class: 'dol' },
        h('div', { id: 'toast', class: 'toast', 'aria-live': 'assertive' }),
        h('div', { id: 'podpowiedzi', class: 'podpowiedzi' }),
        h('div', { id: 'zalacznik' }),
        h('div', { id: 'stan-glosu', class: 'stan-glosu', role: 'status', 'aria-live': 'polite' }),
        form,
        h('p', { class: 'dol__stopka' }, `Zalogowano jako „${t.name ?? 'przeglądarka'}” · poziom ${t.level ?? 'browser'}`))));

  nodesBubbles.clear(); // nowy region role=log: stan węzłów z poprzedniego ekranu jest nieaktualny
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
    const attachment = attachment;
    const text = attachment ? composeMessage(question, dataBlock(attachment.context, attachment.scope)) : question;
    const title = attachment ? `${question} — ${attachment.context.title || addressHost(attachment.context.address)}` : question;
    field.value = '';
    fitHeight(field);
    attachment = null;
    renderAttachment();
    void controller.send(text, title);
    field.focus();
  });

  // Wykonawca narzędzi modelu target=browser (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Poziom urządzeń”): działania w aktywnej karcie okna przeglądarki (to samo okno
  // co odczyt „zapytaj o stronę”). Rozszerzenie działa na kanale SSE (bez WebSocketu klient→rdzeń), więc wynik odsyłamy
  // trasą HTTP POST /api/devices/action-result — tym samym podpisanym klientem co POST /api/conversations.
  const executor: ActionExecutor = {
    adapter: activeTabAdapter(browserWindow),
    send: async (result) => {
      if (E2E) (globalThis as Record<string, unknown>)['__tooWynikDzialania'] = result;
      await client.sendActionResult(result);
    },
  };
  controller = new ConversationController(client, t, {
    change: () => { renderState(); renderThread(); },
    error: toast,
    loggedOut: (reason) => { void logout().then(() => loginScreen(reason)); },
    answerEnd: (text, reason) => { void voice?.onAnswer(text, reason === 'complete'); },
  }, undefined, executor);
  voice?.cancel();
  voice = new VoiceController(client, t, {
    state: renderVoice,
    error: (k) => toast(k),
    send: (text) => controller ? controller.send(text) : Promise.resolve(false),
    openConsentTab: () => { requestOConsent = Date.now(); void chrome.tabs.create({ url: chrome.runtime.getURL('consent.html') }); },
  });
  renderState();
  renderThread();
  controller.start();
  void takePending(handlerWindow).then((z) => { if (z) showSuggestions(z); });
  void takeVoiceStart();
  field.focus();
}

// ---------------------------------------------------------------- głos

const STATE_ICON: Record<VoiceState, string> = { idle: 'mikrofon', listening: 'stop', recognition: 'stop', waiting: 'stop', readout: 'glosnik' };

function renderVoice(s: VoiceState): void {
  const button = document.getElementById('mikrofon');
  const description = document.getElementById('stan-glosu');
  if (!button || !description) return;
  button.dataset['stan'] = s;
  button.setAttribute('aria-pressed', String(s !== 'bezczynny'));
  const label = s === 'bezczynny' ? G.button : s === 'sluchanie' ? G.finish : s === 'odczyt' ? G.interrupt : TEXT.general.cancel;
  button.setAttribute('aria-label', label);
  button.title = s === 'bezczynny' ? template(G.shortcutButton, { hash: 'Alt+Shift+M' }) : label;
  clear(button, icon(STATE_ICON[s]));
  const text = stateDescription(s);
  clear(description, text ? h('span', { class: 'stan-glosu__kropka', 'aria-hidden': 'true' }) : null, text);
  description.dataset['stan'] = s;
}

/** Sygnał startu ze skrótu Alt+Shift+M (tło zapisuje znacznik czasu, panel mógł się dopiero otworzyć). */
async function takeVoiceStart(): Promise<void> {
  const z = await chrome.storage.session.get([VOICE_START_KEY, WINDOW_KEY]);
  if (!currentSignal(z[VOICE_START_KEY])) return;
  if (!windowMode && typeof z[WINDOW_KEY] === 'number') return; // otwarte okno odłączone przejmuje rozmowę głosową
  await chrome.storage.session.remove(VOICE_START_KEY);
  void voice?.start();
}

// ---------------------------------------------------------------- zdarzenia (jeden zestaw słuchaczy na cały panel)

root.addEventListener('click', (z) => {
  const target = z.target as HTMLElement;
  const field = document.getElementById('pole') as HTMLTextAreaElement | null;
  const retry = target.closest<HTMLElement>('[data-ponow]');
  if (retry) { void controller?.retryMessage(retry.dataset['ponow']!); return; }
  const signature = target.closest<HTMLElement>('[data-podpowiedz]');
  if (signature && field) { field.value = signature.dataset['podpowiedz']!; fitHeight(field); field.focus(); return; }
  const action = target.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
  switch (action) {
    case 'strona': void askAboutPage(); break;
    case 'glos': voice?.toggle(); break;
    case 'odlacz': void detach(); break;
    case 'wroc': {
      const panel = openPanel(browserWindow); // synchronicznie w geście kliknięcia
      void panel.then(() => window.close());
      break;
    }
    case 'nowa': controller?.fresh(); attachment = null; renderAttachment(); field?.focus(); break;
    case 'motyw': void toggleTheme(); break;
    case 'wyloguj': void logout().then(() => loginScreen('Wylogowano. Ta przeglądarka nie ma już klucza Danaco Too.')); break;
    case 'dolacz': if (suggestion) { attachment = suggestion; suggestion = null; renderConsent(); renderAttachment(); field?.focus(); } break;
    case 'odrzuc': suggestion = null; renderConsent(); field?.focus(); break;
    case 'zamknij-blad': suggestionError = null; renderConsent(); break;
    case 'usun-zalacznik': attachment = null; renderAttachment(); field?.focus(); break;
    default: break;
  }
});
root.addEventListener('change', (z) => {
  const el = z.target as HTMLInputElement;
  const key = el.dataset['zakres'] as keyof Scope | undefined;
  if (key && suggestion) suggestion = { ...suggestion, scope: { ...suggestion.scope, [key]: el.checked } };
});

// ---------------------------------------------------------------- start

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes[PENDING_KEY]?.newValue && controller) {
    void takePending(handlerWindow).then((z) => { if (z) showSuggestions(z); });
  }
  if (area === 'local' && changes['too-motyw']) void loadTheme().then(applyTheme);
  if (area === 'session' && changes[VOICE_START_KEY]?.newValue && voice) {
    void takeVoiceStart();
  }
  if (area === 'session' && changes[VOICE_CONSENT_KEY]?.newValue && voice && Date.now() - requestOConsent < 120_000) {
    requestOConsent = 0;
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
    document.documentElement.dataset['tryb'] = 'okno';
    trackLocation();
    // Okno odłączone obsługuje zlecenia okna przeglądarki, które mu towarzyszy (nie własnego okna popup).
    void chrome.windows.getAll({ windowTypes: ['normal'] }).then((w) => { browserWindow = (w.find((x) => x.focused) ?? w[0])?.id; handlerWindow = browserWindow; }).catch(() => undefined);
    void chrome.windows.getCurrent().then((w) => { if (w.id !== undefined) return chrome.storage.session.set({ [WINDOW_KEY]: w.id }); return undefined; }).catch(() => undefined);
  } else {
    // Panel boczny żyje w jednym oknie przeglądarki — obsługuje zlecenia tylko tego okna.
    void chrome.windows.getCurrent().then((w) => { handlerWindow = w.id; }).catch(() => undefined);
  }
  document.documentElement.dataset['przegladarka'] = jestFirefox ? 'firefox' : 'chromium';
  const t = await loadIdentity();
  if (t) conversationScreen(t);
  else loginScreen();
}

void start();

if (E2E) {
  // Haczyk wyłącznie w kompilacji testowej: wstrzyknięcie zlecenia jak z menu kontekstowego.
  (globalThis as Record<string, unknown>)['__tooPanelE2E'] = { savePending, voice: () => voice };
}
