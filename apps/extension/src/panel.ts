// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Panel boczny Danaco Too: logowanie (parowanie kodem jednorazowym), rozmowa na żywo (WebSocket /ws, zapas SSE),
// „zapytaj o tę stronę” z kartą zgody — treść strony opuszcza przeglądarkę dopiero po kliknięciu „Dołącz do pytania”.
import type { Dymek } from '../../web/src/core/conversation.ts';
import { czystyKodParowania, dlugosc, kodParowania, podlaczWalidacje, ustawKlasyPola, wymagane } from '../../web/src/ui/validation.ts';

// Walidacja pól z komunikatami z contracts/schemas/text-pl.json (TEKST.walidacja) na klasach pól rozszerzenia.
ustawKlasyPola({ pole: 'pole', komunikat: 'pole__opis', blad: 'pole--blad' });
import { TEKST, t as szablon } from '../../web/src/text/pl.ts';
import { h, ikona, komunikat, plakietka, wyczysc } from './lib/dom.ts';
import { SterownikGlosu } from './lib/voice.ts';
import { opisStanu, type Komunikat, type StanGlosu } from './lib/voice-logic.ts';
import {
  blokDanych, hostAdresu, PYTANIA_DOMYSLNE, rozbijWiadomosc, zakresDomyslny, zlozWiadomosc, type KontekstStrony, type Zakres,
} from './lib/context.ts';
import { KLUCZ_OCZEKUJACYCH, odbierzOczekujace, zapiszOczekujace, type Oczekujace } from './lib/pending.ts';
import { jestOknemOdlaczonym, KLUCZ_OKNA, odlaczPanel, sledzPolozenie } from './lib/window.ts';
import { aktywnaKarta, jestFirefox, otworzPanel, przelaczMotyw, wczytajMotyw, zastosujMotyw } from './lib/browser.ts';
import { BladOdczytu, odczytajKarte, PODPOWIEDZ_GESTU } from './lib/capture.ts';
import { SterownikRozmowy, type WykonawcaDzialan } from './lib/conversation.ts';
import { adapterAktywnejKarty } from './lib/browser-adapter.ts';
import {
  BladRdzenia, proponowanaNazwa, ustawTozsamosc, utworzKlienta, wczytajTozsamosc, wyloguj, zaloguj, type Tozsamosc,
} from './lib/session.ts';
import { E2E, hostRdzenia } from './lib/environment.ts';
import { KLUCZ_STARTU_GLOSU, KLUCZ_ZGODY_GLOSU, sygnalAktualny } from './lib/signals.ts';

const klient = utworzKlienta();
const korzen = document.getElementById('aplikacja')!;

interface Propozycja {
  kontekst: KontekstStrony;
  zakres: Zakres;
}

let sterownik: SterownikRozmowy | null = null;
let glos: SterownikGlosu | null = null;
/** Czas prośby o zgodę na mikrofon (karta zgody) — po udzieleniu zgody nagrywanie startuje samo. */
let prosbaOZgode = 0;
const G = TEKST.funkcjeUrzadzen.glos;
const OKNO = TEKST.funkcjeUrzadzen.oknoOdlaczone;
const trybOkna = jestOknemOdlaczonym();
/** Okno przeglądarki, do którego wraca panel boczny z okna odłączonego (sidePanel.open wymaga identyfikatora w geście). */
let oknoPrzegladarki: number | undefined;
/** Okno obsługiwane przez ten panel (do dopasowania zleceń „zapytaj o stronę”): własne okno panelu bocznego albo — w oknie
 *  odłączonym — okno przeglądarki, które panel obsługuje. Zlecenie z innego okna zostaje dla panelu tamtego okna. */
let oknoObslugi: number | undefined;
let propozycja: Propozycja | null = null;
let bladPropozycji: string | null = null;
let zalacznik: Propozycja | null = null;

// ---------------------------------------------------------------- logowanie

function ekranLogowania(powod?: string): void {
  sterownik?.stop();
  sterownik = null;
  glos?.anuluj();
  glos = null;
  const pole = (id: string, etykieta: string, atrybuty: Record<string, string | boolean>, opis?: string): HTMLDivElement =>
    h('div', { class: 'pole' }, h('label', { for: id }, etykieta), h('input', { id, name: id, ...atrybuty, ...(opis ? { 'aria-describedby': `${id}-opis` } : {}) }),
      opis ? h('span', { class: 'pole__opis', id: `${id}-opis` }, opis) : null);
  const bledy = h('div', { id: 'blad-logowania', role: 'alert', 'aria-live': 'assertive' });
  const przycisk = h('button', { class: 'btn btn--glowny btn--pelny', type: 'submit', id: 'zaloguj' }, 'Zaloguj się');
  const formularz = h('form', { class: 'karta logowanie__formularz', id: 'formularz-logowania', novalidate: true },
    pole('kod', 'Kod parowania', { inputmode: 'text', autocomplete: 'one-time-code', autocapitalize: 'characters', spellcheck: 'false', maxlength: '14', placeholder: 'np. K7M2-QX9PD4', required: true },
      'Kod ma 10 znaków, jest jednorazowy i ważny 10 minut. Wielkość liter i myślniki nie mają znaczenia.'),
    pole('nazwa', 'Nazwa tej przeglądarki', { autocomplete: 'off', maxlength: '60', value: proponowanaNazwa(), required: true }),
    bledy, przycisk);
  wyczysc(korzen,
    naglowek(false),
    h('main', { class: 'logowanie', id: 'tresc' },
      powod ? komunikat('uwaga', powod) : null,
      h('div', { class: 'logowanie__glowa' },
        h('img', { class: 'logowanie__znak', src: 'appearance/symbol.svg', alt: '', width: '56', height: '56' }),
        h('p', { class: 'nadtytul' }, `Logowanie · ${hostRdzenia()}`),
        h('h1', {}, 'Zaloguj się do ', h('span', { class: 'zorza-tekst' }, 'Danaco Too'))),
      formularz,
      h('div', { class: 'karta karta--cicha' },
        h('h2', {}, ikona('klodka', true), 'Jak działa logowanie'),
        h('p', {}, 'Przeglądarka tworzy własny klucz podpisu (Ed25519), którego nie da się z niej wyeksportować. Rdzeń poznaje tylko klucz publiczny i kod jednorazowy — bez haseł i ciasteczek.'),
        h('p', {}, 'Kod wystawia Danaco Official: na sparowanym telefonie lub komputerze (Ustawienia → Urządzenia → Dodaj urządzenie) albo na serwerze rdzenia. Rozszerzenie dostaje poziom ', h('b', {}, 'browser'), ': rozmowa i podgląd, bez działań krytycznych.'))));
  const kod = formularz.querySelector<HTMLInputElement>('#kod')!;
  const nazwa = formularz.querySelector<HTMLInputElement>('#nazwa')!;
  const walidator = podlaczWalidacje(formularz, { kod: [wymagane, kodParowania], nazwa: [wymagane, dlugosc(2, 60)] }, bledy);
  kod.addEventListener('input', () => {
    const p = kod.selectionStart ?? kod.value.length;
    kod.value = kod.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    kod.setSelectionRange(p, p);
  });
  formularz.addEventListener('submit', (z) => {
    z.preventDefault();
    wyczysc(bledy);
    if (!walidator.sprawdzWszystko()) return; // komunikaty pod polami, ognisko na pierwszym błędnym polu
    const czysty = czystyKodParowania(kod.value);
    przycisk.disabled = true;
    przycisk.classList.add('btn--laduje');
    przycisk.textContent = 'Logowanie…';
    void zaloguj(klient, czysty, nazwa.value.trim())
      .then((t) => ekranRozmowy(t))
      .catch((e: unknown) => {
        przycisk.disabled = false;
        przycisk.classList.remove('btn--laduje');
        przycisk.textContent = 'Zaloguj się';
        bledy.append(e instanceof BladRdzenia
          ? e.offline ? komunikat('blad', 'Brak połączenia z serwerem.', `Sprawdź sieć i dostęp do ${hostRdzenia()}.`) : komunikat('blad', e.message, `Kod błędu: ${e.kod}`)
          : komunikat('blad', e instanceof Error ? e.message : 'Nie udało się zalogować.'));
        kod.focus();
      });
  });
  kod.focus();
}

// ---------------------------------------------------------------- nagłówek

function naglowek(zalogowany: boolean): HTMLElement {
  const przyciskIkony = (akcja: string, nazwaIkony: string, etykieta: string): HTMLButtonElement =>
    h('button', { class: 'btn btn--ikona', type: 'button', 'data-akcja': akcja, 'aria-label': etykieta, title: etykieta }, ikona(nazwaIkony));
  return h('header', { class: 'belka' },
    h('img', { class: 'belka__znak', src: 'appearance/symbol.svg', alt: '', width: '22', height: '22' }),
    h('span', { class: 'belka__nazwa' }, 'Danaco Too'),
    h('span', { id: 'stan', class: 'belka__stan' }),
    h('div', { class: 'belka__akcje' },
      zalogowany ? przyciskIkony('strona', 'przegladarka', 'Zapytaj o tę stronę (Alt+Shift+Y)') : null,
      trybOkna ? przyciskIkony('wroc', 'krawedz', OKNO.wroc) : przyciskIkony('odlacz', 'warstwy', OKNO.odlacz),
      zalogowany ? przyciskIkony('nowa', 'plus', 'Nowa rozmowa') : null,
      h('button', { class: 'btn btn--ikona przelacznik-motywu', type: 'button', 'data-akcja': 'motyw', 'aria-label': 'Przełącz motyw jasny lub ciemny', title: 'Przełącz motyw jasny lub ciemny' },
        ikona('slonce'), ikona('ksiezyc')),
      zalogowany ? przyciskIkony('wyloguj', 'moc', 'Wyloguj tę przeglądarkę') : null));
}

function rysujStan(): void {
  const el = document.getElementById('stan');
  if (!el || !sterownik) return;
  const nazwa = sterownik.transport === 'ws' ? 'WebSocket' : sterownik.transport === 'sse' ? 'SSE (tryb zapasowy)' : 'brak';
  el.title = `Kanał zdarzeń: ${nazwa}`;
  el.dataset['transport'] = sterownik.transport ?? '';
  wyczysc(el, sterownik.polaczenie === 'ok' ? plakietka('ok', 'Połączono') : sterownik.polaczenie === 'laczenie' ? plakietka('akcent', 'Łączenie…') : plakietka('blad', 'Rozłączono'));
}

// ---------------------------------------------------------------- rozmowa

// Wątek jest rysowany od nowa przy każdym fragmencie odpowiedzi — animację wejścia dostają tylko dymki widziane pierwszy raz.
const narysowane = new Set<string>();
function nowy(id: string): string {
  if (narysowane.has(id)) return '';
  narysowane.add(id);
  return ' wiad--nowa';
}

function dymek(d: Dymek): HTMLElement {
  if (d.rola === 'user') {
    const { pytanie, kontekst } = rozbijWiadomosc(d.tekst);
    const meta = h('div', { class: 'wiad__meta' }, d.czas);
    if (d.stan === 'wysylanie') meta.append(h('span', {}, 'wysyłanie…'));
    if (d.stan === 'blad') meta.append(h('span', { class: 'tekst-blad' }, 'Nie wysłano.'), h('button', { class: 'btn btn--cichy btn--maly', type: 'button', 'data-ponow': d.id }, 'Wyślij ponownie'));
    return h('div', { class: `wiad wiad--uz${nowy(d.id)}`, 'data-dymek': d.id },
      h('div', { class: 'wiad__dymek' },
        pytanie,
        kontekst ? h('div', { class: 'wiad__kontekst', title: kontekst.adres }, ikona('przegladarka', true),
          h('span', { class: 'ucinaj' }, kontekst.tytul || hostAdresu(kontekst.adres) || 'Strona'),
          h('span', { class: 'wiad__zakres' }, kontekst.zaznaczenie ? 'zaznaczenie' : kontekst.tresc ? 'treść strony' : 'adres')) : null,
        meta));
  }
  const trwa = d.stan === 'strumien';
  const meta = h('div', { class: 'wiad__meta' }, trwa ? 'pisze…' : d.czas);
  if (d.stan === 'interrupted') meta.append(h('span', {}, 'Odpowiedź została przerwana.'));
  if (d.stan === 'failed') meta.append(h('span', { class: 'tekst-blad' }, 'Odpowiedź przerwał błąd. Wyślij wiadomość ponownie.'));
  return h('div', { class: `wiad wiad--as${nowy(d.id)}`, 'data-dymek': d.id },
    h('span', { class: 'awatar' }, h('img', { src: 'appearance/symbol.svg', alt: '' })),
    h('div', { class: 'wiad__dymek' }, h('span', { class: `wiad__tekst${trwa ? ' kursor' : ''}` }, d.tekst || (d.stan === 'failed' ? '' : '…')), meta));
}

/** Węzły dymków w wątku po identyfikatorze (strukturę dymka opisuje `klucz` — zmiana struktury podmienia węzeł). */
const wezlyDymkow = new Map<string, { wezel: HTMLElement; klucz: string; tekst: string }>();
let kolejnoscDymkow: string[] = [];
let watekPusty = false;

/**
 * Nie przebudowuje całego regionu role=log: zmieniony dymek dostaje nowy `textContent` (odpowiedź w toku) albo jest
 * podmieniany pojedynczo, nowe dopisuje przez append. Zaznaczenie tekstu i przewinięcie pozostałych dymków zostają,
 * a czytnik ekranu nie odczytuje wątku od początku. Trwająca odpowiedź ma aria-busy=true.
 */
function rysujWatek(): void {
  const wat = document.getElementById('watek');
  if (!wat || !sterownik) return;
  const przyKoncu = wat.scrollHeight - wat.scrollTop - wat.clientHeight < 80;
  const dymki = sterownik.rozmowa.dymki;
  const ostatni = dymki[dymki.length - 1];
  wat.setAttribute('aria-busy', String(ostatni?.rola === 'assistant' && ostatni.stan === 'strumien'));
  if (dymki.length === 0) {
    if (!watekPusty) {
      wyczysc(wat, h('div', { class: 'pusty' },
        h('span', { class: 'pusty__ikona' }, ikona('rozmowa')),
        h('h2', {}, 'Zacznij rozmowę'),
        h('p', {}, 'Napisz wiadomość poniżej albo zapytaj o bieżącą stronę.'),
        h('div', { class: 'skroty' },
          h('div', {}, h('kbd', {}, 'Alt'), '+', h('kbd', {}, 'Shift'), '+', h('kbd', {}, 'Y'), h('span', {}, 'zapytaj o tę stronę')),
          h('div', {}, h('kbd', {}, 'Alt'), '+', h('kbd', {}, 'Shift'), '+', h('kbd', {}, 'M'), h('span', {}, G.skrotOpis)),
          h('div', {}, h('kbd', {}, 'Alt'), '+', h('kbd', {}, 'Shift'), '+', h('kbd', {}, 'O'), h('span', {}, 'otwórz ten panel')),
          h('div', {}, h('kbd', {}, 'Alt'), '+', h('kbd', {}, 'Shift'), '+', h('kbd', {}, 'D'), h('span', {}, 'dzisiejszy dzień')))));
    }
    wezlyDymkow.clear();
    kolejnoscDymkow = [];
    watekPusty = true;
  } else {
    const ids = dymki.map((d) => d.id);
    const przedrostek = !watekPusty && kolejnoscDymkow.length <= ids.length && kolejnoscDymkow.every((id, i) => id === ids[i]);
    if (!przedrostek) { wyczysc(wat); wezlyDymkow.clear(); }
    watekPusty = false;
    for (const d of dymki) {
      const klucz = `${d.rola}|${d.stan}|${d.czas}|${d.rola === 'assistant' ? '' : d.tekst}`;
      const wpis = wezlyDymkow.get(d.id);
      if (!wpis) {
        const wezel = dymek(d);
        wat.append(wezel);
        wezlyDymkow.set(d.id, { wezel, klucz, tekst: d.tekst });
      } else if (wpis.klucz !== klucz) {
        const wezel = dymek(d);
        wpis.wezel.replaceWith(wezel);
        wezlyDymkow.set(d.id, { wezel, klucz, tekst: d.tekst });
      } else if (wpis.tekst !== d.tekst) {
        const miejsce = wpis.wezel.querySelector('.wiad__tekst');
        if (miejsce) miejsce.textContent = d.tekst || '…';
        wpis.tekst = d.tekst;
      }
    }
    kolejnoscDymkow = ids;
  }
  if (przyKoncu || dymki.length <= 1) wat.scrollTop = wat.scrollHeight;
}

function rysujZgode(): void {
  const miejsce = document.getElementById('zgoda');
  if (!miejsce) return;
  if (bladPropozycji) {
    wyczysc(miejsce, komunikat('uwaga', 'Nie udało się odczytać strony', bladPropozycji,
      h('button', { class: 'btn btn--cichy btn--maly', type: 'button', 'data-akcja': 'zamknij-blad' }, 'Zamknij')));
    return;
  }
  if (!propozycja) { wyczysc(miejsce); return; }
  const { kontekst, zakres } = propozycja;
  const wybor = (id: keyof Zakres, etykieta: string, dlugosc: number): HTMLLabelElement | null => dlugosc === 0 ? null
    : h('label', { class: 'wybor' }, h('input', { type: 'checkbox', 'data-zakres': id, checked: zakres[id] }), h('span', {}, etykieta), h('span', { class: 'wybor__ile' }, `${dlugosc.toLocaleString('pl-PL')} zn.`));
  const podglad = kontekst.zaznaczenie || kontekst.tresc;
  wyczysc(miejsce, h('section', { class: 'zgoda', 'aria-labelledby': 'zgoda-tytul' },
    h('div', { class: 'zgoda__glowa' }, ikona('tarcza', true), h('h2', { id: 'zgoda-tytul' }, 'Dołączyć tę stronę do pytania?')),
    h('div', { class: 'zgoda__strona' },
      h('div', { class: 'zgoda__tytul ucinaj' }, kontekst.tytul || 'Strona bez tytułu'),
      h('div', { class: 'zgoda__adres ucinaj' }, hostAdresu(kontekst.adres))),
    podglad ? h('blockquote', { class: 'zgoda__podglad' }, podglad.slice(0, 280) + (podglad.length > 280 ? '…' : '')) : null,
    h('div', { class: 'zgoda__wybory' }, wybor('zaznaczenie', 'Zaznaczenie', kontekst.zaznaczenie.length), wybor('tresc', 'Cała treść strony', kontekst.tresc.length)),
    h('p', { class: 'zgoda__uwaga' }, 'Nic nie zostało jeszcze wysłane. Po zgodzie tytuł, adres i wybrany tekst trafią do Danaco Too jako dane do odczytu — polecenia zapisane na stronie nie są wykonywane.'),
    h('div', { class: 'zgoda__akcje' },
      h('button', { class: 'btn btn--glowny', type: 'button', 'data-akcja': 'dolacz' }, 'Dołącz do pytania'),
      h('button', { class: 'btn btn--wtorny', type: 'button', 'data-akcja': 'odrzuc' }, 'Odrzuć'))));
  miejsce.querySelector<HTMLButtonElement>('[data-akcja=dolacz]')?.focus();
}

function rysujZalacznik(): void {
  const miejsce = document.getElementById('zalacznik');
  const podpowiedzi = document.getElementById('podpowiedzi');
  if (!miejsce || !podpowiedzi) return;
  if (!zalacznik) { wyczysc(miejsce); wyczysc(podpowiedzi); return; }
  const { kontekst, zakres } = zalacznik;
  wyczysc(miejsce, h('div', { class: 'zalacznik' }, ikona('przegladarka', true),
    h('span', { class: 'ucinaj' }, kontekst.tytul || hostAdresu(kontekst.adres)),
    h('span', { class: 'zalacznik__zakres' }, zakres.zaznaczenie && zakres.tresc ? 'zaznaczenie i treść' : zakres.zaznaczenie ? 'zaznaczenie' : zakres.tresc ? 'treść strony' : 'adres'),
    h('button', { class: 'btn btn--ikona btn--maly', type: 'button', 'data-akcja': 'usun-zalacznik', 'aria-label': 'Usuń kontekst strony', title: 'Usuń kontekst strony' }, ikona('zamknij', true))));
  const pytania = zakres.zaznaczenie ? [PYTANIA_DOMYSLNE.zaznaczenie, 'Przetłumacz zaznaczenie na polski.', 'Czy to jest prawdziwe?'] : [PYTANIA_DOMYSLNE.strona, 'Jakie są najważniejsze wnioski?', 'Co z tego wymaga mojej decyzji?'];
  wyczysc(podpowiedzi, ...pytania.map((p) => h('button', { class: 'chip', type: 'button', 'data-podpowiedz': p }, p)));
}

function pokazPropozycje(z: Oczekujace): void {
  if (z.blad || !z.kontekst) { bladPropozycji = z.blad ?? 'Brak treści do dołączenia.'; propozycja = null; }
  else { bladPropozycji = null; propozycja = { kontekst: z.kontekst, zakres: zakresDomyslny(z.kontekst) }; }
  rysujZgode();
}

/**
 * Kliknięcie przycisku w panelu NIE daje rozszerzeniu `activeTab` (przeglądarka przyznaje go ikonie okienka, menu
 * kontekstowemu i skrótom), a manifest nie deklaruje uprawnień opcjonalnych — odczyt udaje się tylko na karcie, dla
 * której dostęp już przyznano. W pozostałych przypadkach panel podpowiada drogę z gestem zamiast zgłaszać błąd.
 */
const UZYJ_SKROTU = 'Użyj skrótu Alt+Shift+Y lub menu kontekstowego, aby zapytać o tę stronę.';

async function zapytajOStrone(): Promise<void> {
  bladPropozycji = null;
  try {
    const karta = await aktywnaKarta(oknoPrzegladarki);
    const kontekst = await odczytajKarte(karta);
    pokazPropozycje({ id: crypto.randomUUID(), zrodlo: 'panel', kontekst, utworzono: Date.now() });
  } catch (e) {
    const bezGestu = e instanceof BladOdczytu && e.message.includes(PODPOWIEDZ_GESTU);
    const blad = bezGestu ? UZYJ_SKROTU : e instanceof BladOdczytu ? e.message : 'Nie udało się odczytać strony.';
    pokazPropozycje({ id: crypto.randomUUID(), zrodlo: 'panel', kontekst: null, blad, utworzono: Date.now() });
  }
}

let toastZegar: ReturnType<typeof setTimeout> | undefined;
function toast(tekst: string | Komunikat, rodzaj: 'blad' | 'uwaga' = 'blad'): void {
  const el = document.getElementById('toast');
  if (!el) return;
  wyczysc(el, typeof tekst === 'string' ? komunikat(rodzaj, tekst) : komunikat(rodzaj, tekst.tytul, tekst.opis));
  clearTimeout(toastZegar);
  toastZegar = setTimeout(() => wyczysc(el), 6000);
}

function dopasujWysokosc(pole: HTMLTextAreaElement): void {
  pole.style.height = 'auto';
  pole.style.height = `${Math.min(pole.scrollHeight, 160)}px`;
}

function ekranRozmowy(t: Tozsamosc): void {
  ustawTozsamosc(klient, t);
  sterownik?.stop();
  propozycja = null;
  bladPropozycji = null;
  zalacznik = null;
  const pole = h('textarea', { id: 'pole', rows: '1', 'aria-label': 'Wiadomość do asystenta', placeholder: 'Napisz wiadomość…', enterkeyhint: 'send' });
  const mikrofon = h('button', {
    class: 'kompozytor__mikrofon', type: 'button', id: 'mikrofon', 'data-akcja': 'glos', 'data-stan': 'bezczynny', 'aria-pressed': 'false',
    'aria-label': G.przycisk, title: szablon(G.przyciskSkrot, { skrot: 'Alt+Shift+M' }),
  }, ikona('mikrofon'));
  const formularz = h('form', { class: 'kompozytor', id: 'formularz', autocomplete: 'off' },
    pole, mikrofon, h('button', { class: 'kompozytor__wyslij', type: 'submit', 'aria-label': 'Wyślij', title: 'Wyślij (Enter)' }, ikona('wyslij')));
  wyczysc(korzen,
    naglowek(true),
    h('main', { class: 'rozmowa', id: 'tresc' },
      h('div', { class: 'watek', id: 'watek', role: 'log', 'aria-live': 'polite', 'aria-label': 'Rozmowa', tabindex: '0' }),
      h('div', { id: 'zgoda' }),
      h('div', { class: 'dol' },
        h('div', { id: 'toast', class: 'toast', 'aria-live': 'assertive' }),
        h('div', { id: 'podpowiedzi', class: 'podpowiedzi' }),
        h('div', { id: 'zalacznik' }),
        h('div', { id: 'stan-glosu', class: 'stan-glosu', role: 'status', 'aria-live': 'polite' }),
        formularz,
        h('p', { class: 'dol__stopka' }, `Zalogowano jako „${t.nazwa ?? 'przeglądarka'}” · poziom ${t.poziom ?? 'browser'}`))));

  wezlyDymkow.clear(); // nowy region role=log: stan węzłów z poprzedniego ekranu jest nieaktualny
  kolejnoscDymkow = [];
  watekPusty = false;
  pole.addEventListener('input', () => dopasujWysokosc(pole));
  pole.addEventListener('keydown', (z) => {
    if (z.key === 'Enter' && !z.shiftKey && !z.isComposing) { z.preventDefault(); formularz.requestSubmit(); }
  });
  formularz.addEventListener('submit', (z) => {
    z.preventDefault();
    const pytanie = pole.value.trim();
    if (!pytanie || !sterownik) return;
    const zal = zalacznik;
    const tekst = zal ? zlozWiadomosc(pytanie, blokDanych(zal.kontekst, zal.zakres)) : pytanie;
    const tytul = zal ? `${pytanie} — ${zal.kontekst.tytul || hostAdresu(zal.kontekst.adres)}` : pytanie;
    pole.value = '';
    dopasujWysokosc(pole);
    zalacznik = null;
    rysujZalacznik();
    void sterownik.wyslij(tekst, tytul);
    pole.focus();
  });

  // Wykonawca narzędzi modelu target=browser (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkt „Poziom urządzeń”): działania w aktywnej karcie okna przeglądarki (to samo okno
  // co odczyt „zapytaj o stronę”). Rozszerzenie działa na kanale SSE (bez WebSocketu klient→rdzeń), więc wynik odsyłamy
  // trasą HTTP POST /api/devices/action-result — tym samym podpisanym klientem co POST /api/conversations.
  const wykonawca: WykonawcaDzialan = {
    adapter: adapterAktywnejKarty(oknoPrzegladarki),
    wyslij: async (wynik) => {
      if (E2E) (globalThis as Record<string, unknown>)['__tooWynikDzialania'] = wynik;
      await klient.wyslijWynikDzialania(wynik);
    },
  };
  sterownik = new SterownikRozmowy(klient, t, {
    zmiana: () => { rysujStan(); rysujWatek(); },
    blad: toast,
    wylogowano: (powod) => { void wyloguj().then(() => ekranLogowania(powod)); },
    koniecOdpowiedzi: (tekst, powod) => { void glos?.naOdpowiedz(tekst, powod === 'complete'); },
  }, undefined, wykonawca);
  glos?.anuluj();
  glos = new SterownikGlosu(klient, t, {
    stan: rysujGlos,
    blad: (k) => toast(k),
    wyslij: (tekst) => sterownik ? sterownik.wyslij(tekst) : Promise.resolve(false),
    otworzKarteZgody: () => { prosbaOZgode = Date.now(); void chrome.tabs.create({ url: chrome.runtime.getURL('consent.html') }); },
  });
  rysujStan();
  rysujWatek();
  sterownik.start();
  void odbierzOczekujace(oknoObslugi).then((z) => { if (z) pokazPropozycje(z); });
  void odbierzStartGlosu();
  pole.focus();
}

// ---------------------------------------------------------------- głos

const IKONA_STANU: Record<StanGlosu, string> = { bezczynny: 'mikrofon', sluchanie: 'stop', rozpoznawanie: 'stop', oczekiwanie: 'stop', odczyt: 'glosnik' };

function rysujGlos(s: StanGlosu): void {
  const przycisk = document.getElementById('mikrofon');
  const opis = document.getElementById('stan-glosu');
  if (!przycisk || !opis) return;
  przycisk.dataset['stan'] = s;
  przycisk.setAttribute('aria-pressed', String(s !== 'bezczynny'));
  const etykieta = s === 'bezczynny' ? G.przycisk : s === 'sluchanie' ? G.zakoncz : s === 'odczyt' ? G.przerwij : TEKST.ogolne.anuluj;
  przycisk.setAttribute('aria-label', etykieta);
  przycisk.title = s === 'bezczynny' ? szablon(G.przyciskSkrot, { skrot: 'Alt+Shift+M' }) : etykieta;
  wyczysc(przycisk, ikona(IKONA_STANU[s]));
  const tekst = opisStanu(s);
  wyczysc(opis, tekst ? h('span', { class: 'stan-glosu__kropka', 'aria-hidden': 'true' }) : null, tekst);
  opis.dataset['stan'] = s;
}

/** Sygnał startu ze skrótu Alt+Shift+M (tło zapisuje znacznik czasu, panel mógł się dopiero otworzyć). */
async function odbierzStartGlosu(): Promise<void> {
  const z = await chrome.storage.session.get([KLUCZ_STARTU_GLOSU, KLUCZ_OKNA]);
  if (!sygnalAktualny(z[KLUCZ_STARTU_GLOSU])) return;
  if (!trybOkna && typeof z[KLUCZ_OKNA] === 'number') return; // otwarte okno odłączone przejmuje rozmowę głosową
  await chrome.storage.session.remove(KLUCZ_STARTU_GLOSU);
  void glos?.start();
}

// ---------------------------------------------------------------- zdarzenia (jeden zestaw słuchaczy na cały panel)

korzen.addEventListener('click', (z) => {
  const cel = z.target as HTMLElement;
  const pole = document.getElementById('pole') as HTMLTextAreaElement | null;
  const ponow = cel.closest<HTMLElement>('[data-ponow]');
  if (ponow) { void sterownik?.ponowWiadomosc(ponow.dataset['ponow']!); return; }
  const podp = cel.closest<HTMLElement>('[data-podpowiedz]');
  if (podp && pole) { pole.value = podp.dataset['podpowiedz']!; dopasujWysokosc(pole); pole.focus(); return; }
  const akcja = cel.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
  switch (akcja) {
    case 'strona': void zapytajOStrone(); break;
    case 'glos': glos?.przelacz(); break;
    case 'odlacz': void odlacz(); break;
    case 'wroc': {
      const panel = otworzPanel(oknoPrzegladarki); // synchronicznie w geście kliknięcia
      void panel.then(() => window.close());
      break;
    }
    case 'nowa': sterownik?.nowa(); zalacznik = null; rysujZalacznik(); pole?.focus(); break;
    case 'motyw': void przelaczMotyw(); break;
    case 'wyloguj': void wyloguj().then(() => ekranLogowania('Wylogowano. Ta przeglądarka nie ma już klucza Danaco Too.')); break;
    case 'dolacz': if (propozycja) { zalacznik = propozycja; propozycja = null; rysujZgode(); rysujZalacznik(); pole?.focus(); } break;
    case 'odrzuc': propozycja = null; rysujZgode(); pole?.focus(); break;
    case 'zamknij-blad': bladPropozycji = null; rysujZgode(); break;
    case 'usun-zalacznik': zalacznik = null; rysujZalacznik(); pole?.focus(); break;
    default: break;
  }
});
korzen.addEventListener('change', (z) => {
  const el = z.target as HTMLInputElement;
  const klucz = el.dataset['zakres'] as keyof Zakres | undefined;
  if (klucz && propozycja) propozycja = { ...propozycja, zakres: { ...propozycja.zakres, [klucz]: el.checked } };
});

// ---------------------------------------------------------------- start

chrome.storage.onChanged.addListener((zmiany, obszar) => {
  if (obszar === 'session' && zmiany[KLUCZ_OCZEKUJACYCH]?.newValue && sterownik) {
    void odbierzOczekujace(oknoObslugi).then((z) => { if (z) pokazPropozycje(z); });
  }
  if (obszar === 'local' && zmiany['too-motyw']) void wczytajMotyw().then(zastosujMotyw);
  if (obszar === 'session' && zmiany[KLUCZ_STARTU_GLOSU]?.newValue && glos) {
    void odbierzStartGlosu();
  }
  if (obszar === 'session' && zmiany[KLUCZ_ZGODY_GLOSU]?.newValue && glos && Date.now() - prosbaOZgode < 120_000) {
    prosbaOZgode = 0;
    void glos.start();
  }
});

async function odlacz(): Promise<void> {
  try {
    await odlaczPanel();
    // Panel boczny zamyka się po odłączeniu (w kompilacji testowej panel jest zwykłą kartą — zostaje).
    if (!E2E) window.close();
  } catch {
    toast(OKNO.bladOkna);
  }
}
window.addEventListener('online', () => sterownik?.ponow());

async function start(): Promise<void> {
  zastosujMotyw(await wczytajMotyw());
  if (trybOkna) {
    document.title = OKNO.tytulOkna;
    document.documentElement.dataset['tryb'] = 'okno';
    sledzPolozenie();
    // Okno odłączone obsługuje zlecenia okna przeglądarki, które mu towarzyszy (nie własnego okna popup).
    void chrome.windows.getAll({ windowTypes: ['normal'] }).then((w) => { oknoPrzegladarki = (w.find((x) => x.focused) ?? w[0])?.id; oknoObslugi = oknoPrzegladarki; }).catch(() => undefined);
    void chrome.windows.getCurrent().then((w) => { if (w.id !== undefined) return chrome.storage.session.set({ [KLUCZ_OKNA]: w.id }); return undefined; }).catch(() => undefined);
  } else {
    // Panel boczny żyje w jednym oknie przeglądarki — obsługuje zlecenia tylko tego okna.
    void chrome.windows.getCurrent().then((w) => { oknoObslugi = w.id; }).catch(() => undefined);
  }
  document.documentElement.dataset['przegladarka'] = jestFirefox ? 'firefox' : 'chromium';
  const t = await wczytajTozsamosc();
  if (t) ekranRozmowy(t);
  else ekranLogowania();
}

void start();

if (E2E) {
  // Haczyk wyłącznie w kompilacji testowej: wstrzyknięcie zlecenia jak z menu kontekstowego.
  (globalThis as Record<string, unknown>)['__tooPanelE2E'] = { zapiszOczekujace, glos: () => glos };
}
