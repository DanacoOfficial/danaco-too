// Okno główne: rozmowa (strumień przez WS), decyzje, ustawienia, parowanie.
import './styles.css';
import type { ChatChunk, ChatEnd, DecisionInfo, Envelope, ConversationInfo } from '@danaco-too/contract';
import { tooBlad, tooKartaDecyzji, tooPasekStanu, tooPustyStan, tooWiadomosc } from './komponenty/too-elementy';
import {
  dodajWiadomoscUzytkownika,
  pustaRozmowa,
  zastosujFragment,
  zastosujKoniec,
  zHistorii,
  type StanRozmowy,
} from './lib/czat';
import { el } from './lib/dom';
import { wywolaj } from './lib/most';
import { BladRdzenia, type WynikHttp } from './lib/rdzen';
import { api, pobierzStan, uruchomSesje, type StanUrzadzenia } from './lib/sesja';
import { nazwaPoziomu, normalizujAdres, normalizujKod, POZIOMY_AUTONOMII } from './lib/ustawienia';
import type { SesjaWs, StanPolaczenia } from './lib/ws';

type Zakladka = 'rozmowa' | 'ustawienia';

const korzen = document.getElementById('too-aplikacja')!;
let urzadzenie: StanUrzadzenia;
let sesja: SesjaWs | null = null;
let stanPolaczenia: StanPolaczenia = 'laczenie';
let zakladka: Zakladka = 'rozmowa';
let rozmowy: ConversationInfo[] = [];
let rozmowa: StanRozmowy = pustaRozmowa('');
let decyzje: DecisionInfo[] = [];
let komunikat = '';

const opisBledu = (e: unknown): string =>
  e instanceof BladRdzenia ? e.message : typeof e === 'string' ? e : e instanceof Error ? e.message : 'Nieoczekiwany błąd';

function naZdarzenie(k: Envelope): void {
  switch (k.type) {
    case 'chat.chunk':
      rozmowa = zastosujFragment(rozmowa, k.payload as unknown as ChatChunk);
      odswiezWiadomosci();
      break;
    case 'chat.end':
      rozmowa = zastosujKoniec(rozmowa, k.payload as unknown as ChatEnd);
      odswiezWiadomosci();
      if (document.hidden) void wywolaj('powiadom', { tytul: 'Danaco Too', tresc: 'Odpowiedź jest gotowa.' });
      break;
    case 'decisions.pending':
    case 'notify.created':
      void wczytajDecyzje();
      if (document.hidden && k.type === 'notify.created') {
        const p = k.payload as { title?: string };
        void wywolaj('powiadom', { tytul: 'Danaco Too', tresc: p.title ?? 'Nowe powiadomienie' });
      }
      break;
  }
}

function naStan(s: StanPolaczenia): void {
  stanPolaczenia = s;
  const miejsce = document.getElementById('too-stan-miejsce');
  if (miejsce) miejsce.replaceChildren(tooPasekStanu(s));
}

async function wczytajDecyzje(): Promise<void> {
  try {
    decyzje = (await api.decyzje()).items;
  } catch {
    decyzje = [];
  }
  const p = document.getElementById('too-decyzje');
  if (p) rysujDecyzje(p);
}

function rysujDecyzje(p: HTMLElement): void {
  p.replaceChildren(
    ...(decyzje.length
      ? decyzje.map((d) =>
          tooKartaDecyzji(d, (x) =>
            api.pokazDecyzjeWSesji(x.id).catch((e) => {
              komunikat = opisBledu(e);
              rysuj();
            }),
          ),
        )
      : [tooPustyStan('Brak decyzji oczekujących.')]),
  );
}

function odswiezWiadomosci(): void {
  const l = document.getElementById('too-wiadomosci');
  if (!l) return;
  l.replaceChildren(...(rozmowa.wiadomosci.length ? rozmowa.wiadomosci.map(tooWiadomosc) : [tooPustyStan('Napisz do Danaco Official.')]));
  l.scrollTop = l.scrollHeight;
}

async function otworzRozmowe(id: string): Promise<void> {
  try {
    rozmowa = zHistorii(id, (await api.historia(id)).items);
  } catch (e) {
    komunikat = opisBledu(e);
    rozmowa = pustaRozmowa(id);
  }
  rysuj();
}

async function nowaRozmowa(): Promise<void> {
  try {
    const r = await api.zalozRozmowe('Rozmowa');
    rozmowy = [r, ...rozmowy];
    rozmowa = pustaRozmowa(r.conversationId);
  } catch (e) {
    komunikat = opisBledu(e);
  }
  rysuj();
}

async function wyslij(tekst: string): Promise<void> {
  const t = tekst.trim();
  if (!t) return;
  try {
    if (!rozmowa.id) {
      const r = await api.zalozRozmowe(t.slice(0, 60));
      rozmowy = [r, ...rozmowy];
      rozmowa = pustaRozmowa(r.conversationId);
    }
    const clientId = crypto.randomUUID();
    rozmowa = dodajWiadomoscUzytkownika(rozmowa, clientId, t);
    odswiezWiadomosci();
    await api.wyslij(rozmowa.id, t, clientId);
    komunikat = '';
  } catch (e) {
    komunikat = opisBledu(e);
    rysuj();
  }
}

// ---------- widoki ----------

function widokParowania(): HTMLElement {
  const adres = el('input', { class: 'too-pole', id: 'too-adres', type: 'url', placeholder: 'https://rdzen.example.pl', value: urzadzenie.coreUrl, 'data-testid': 'pole-adresu' });
  const kod = el('input', { class: 'too-pole', id: 'too-kod', type: 'text', placeholder: 'KOD JEDNORAZOWY', maxlength: '14', autocomplete: 'off', 'data-testid': 'pole-kodu' });
  const blad = el('div', { id: 'too-parowanie-blad' });
  const przycisk = el('button', { class: 'too-przycisk too-przycisk--glowny', type: 'button', 'data-testid': 'przycisk-paruj' }, 'Sparuj z rdzeniem');
  przycisk.addEventListener('click', async () => {
    blad.replaceChildren();
    const a = normalizujAdres(adres.value);
    const k = normalizujKod(kod.value);
    if (a.blad || k.blad) return void blad.replaceChildren(tooBlad((a.blad ?? k.blad)!));
    przycisk.disabled = true;
    try {
      await wywolaj<string>('ustaw_adres_rdzenia', { adres: a.adres });
      const w = await wywolaj<WynikHttp>('rdzen_parowanie', { kod: k.kod, nazwa: 'Komputer z Windows' });
      if (w.status >= 400) {
        const b = JSON.parse(w.body || '{}') as { message?: string };
        throw new Error(b.message ?? `Rdzeń odpowiedział kodem ${w.status}`);
      }
      await start();
    } catch (e) {
      blad.replaceChildren(tooBlad(opisBledu(e)));
      przycisk.disabled = false;
    }
  });
  return el(
    'section',
    { class: 'too-parowanie', 'data-testid': 'ekran-parowania' },
    el('h1', { class: 'too-tytul-ekranu' }, 'Połącz z rdzeniem Danaco Too'),
    el('p', { class: 'too-pusty' }, 'Wpisz adres rdzenia i kod jednorazowy, który Danaco Official wystawił dla tego komputera.'),
    el('label', { class: 'too-etykieta', for: 'too-adres' }, 'Adres rdzenia'),
    adres,
    el('label', { class: 'too-etykieta', for: 'too-kod' }, 'Kod parowania'),
    kod,
    blad,
    przycisk,
  );
}

function widokRozmowy(): HTMLElement {
  const lista = el('nav', { class: 'too-lista-rozmow', 'data-testid': 'lista-rozmow', 'aria-label': 'Rozmowy' });
  const nowa = el('button', { class: 'too-przycisk', type: 'button' }, 'Nowa rozmowa');
  nowa.addEventListener('click', () => void nowaRozmowa());
  lista.append(nowa);
  for (const r of rozmowy) {
    const b = el('button', { class: `too-pozycja${r.conversationId === rozmowa.id ? ' too-pozycja--aktywna' : ''}`, type: 'button' }, r.title || 'Rozmowa');
    b.addEventListener('click', () => void otworzRozmowe(r.conversationId));
    lista.append(b);
  }

  const pole = el('textarea', { class: 'too-pole too-pole--wiadomosc', id: 'too-pole-wiadomosci', rows: '2', placeholder: 'Napisz wiadomość…', 'data-testid': 'pole-wiadomosci' });
  const wyslijPrzycisk = el('button', { class: 'too-przycisk too-przycisk--glowny', type: 'button', 'data-testid': 'przycisk-wyslij' }, 'Wyślij');
  const mikrofon = el('button', { class: 'too-przycisk', type: 'button', disabled: true, title: 'Głos — dostępny w późniejszej fazie', 'data-testid': 'przycisk-mikrofon', 'aria-label': 'Mikrofon (niedostępny)' }, 'Mikrofon');
  const wyslijTekst = () => {
    const t = pole.value;
    pole.value = '';
    void wyslij(t);
  };
  wyslijPrzycisk.addEventListener('click', wyslijTekst);
  pole.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      wyslijTekst();
    }
  });

  const wiadomosci = el('div', { class: 'too-wiadomosci', id: 'too-wiadomosci', 'data-testid': 'lista-wiadomosci', 'aria-live': 'polite' });
  const decyzjeKolumna = el('aside', { class: 'too-panel-teraz', 'aria-label': 'Teraz' }, el('h2', { class: 'too-naglowek' }, 'Teraz'), el('div', { id: 'too-decyzje' }));

  const srodek = el(
    'section',
    { class: 'too-rozmowa' },
    komunikat ? tooBlad(komunikat) : null,
    wiadomosci,
    el('div', { class: 'too-kompozytor' }, pole, el('div', { class: 'too-kompozytor__akcje' }, mikrofon, wyslijPrzycisk)),
  );
  queueMicrotask(() => {
    odswiezWiadomosci();
    rysujDecyzje(document.getElementById('too-decyzje')!);
  });
  return el('div', { class: 'too-uklad' }, lista, srodek, decyzjeKolumna);
}

function widokUstawien(): HTMLElement {
  const autostart = el('input', { type: 'checkbox', id: 'too-autostart', 'data-testid': 'przelacznik-autostart' });
  void wywolaj<boolean>('autostart_stan').then((w) => (autostart.checked = w)).catch(() => {});
  autostart.addEventListener('change', () => void wywolaj<boolean>('autostart_ustaw', { wlaczony: autostart.checked }).then((w) => (autostart.checked = w)));

  const adres = el('input', { class: 'too-pole', id: 'too-adres-ust', type: 'url', value: urzadzenie.coreUrl, 'data-testid': 'ustawienia-adres' });
  const wynik = el('div', { id: 'too-ust-wynik', role: 'status' });
  const zapisz = el('button', { class: 'too-przycisk', type: 'button' }, 'Zapisz adres');
  zapisz.addEventListener('click', async () => {
    const a = normalizujAdres(adres.value);
    if (a.blad) return void wynik.replaceChildren(tooBlad(a.blad));
    try {
      urzadzenie.coreUrl = await wywolaj<string>('ustaw_adres_rdzenia', { adres: a.adres });
      wynik.replaceChildren('Zapisano. Połączenie zostanie ponowione.');
      await start();
    } catch (e) {
      wynik.replaceChildren(tooBlad(opisBledu(e)));
    }
  });

  const autonomia = el('div', { id: 'too-autonomia', 'data-testid': 'ustawienia-autonomia' }, tooPustyStan('Wczytywanie…'));
  void api
    .autonomia()
    .then((a) => {
      const pozycje = [{ category: '*', level: a.defaultLevel, lockedMaxLevel: 3, description: 'Poziom domyślny' }, ...a.items];
      autonomia.replaceChildren(
        ...pozycje.map((p) => {
          const s = el('select', { class: 'too-pole', 'aria-label': `Poziom autonomii: ${p.category}` });
          for (const o of POZIOMY_AUTONOMII) {
            const opt = el('option', { value: String(o.poziom), title: o.opis }, `${o.poziom} — ${o.nazwa}`);
            if (o.poziom > p.lockedMaxLevel) opt.setAttribute('disabled', '');
            if (o.poziom === p.level) opt.setAttribute('selected', '');
            s.append(opt);
          }
          s.addEventListener('change', () =>
            void api.zmienAutonomie(p.category, Number(s.value)).then(
              () => (wynik.textContent = `Autonomia „${p.category === '*' ? 'domyślna' : p.category}”: ${nazwaPoziomu(Number(s.value))}.`),
              (e) => wynik.replaceChildren(tooBlad(opisBledu(e))),
            ),
          );
          return el('div', { class: 'too-wiersz-ust' }, el('div', {}, el('strong', {}, p.category === '*' ? 'Domyślny' : p.category), el('div', { class: 'too-pusty' }, p.description)), s);
        }),
      );
    })
    .catch((e) => autonomia.replaceChildren(tooBlad(opisBledu(e))));

  const odlacz = el('button', { class: 'too-przycisk too-przycisk--niebezp', type: 'button' }, 'Odłącz to urządzenie');
  odlacz.addEventListener('click', async () => {
    await wywolaj('odlacz_urzadzenie');
    await start();
  });

  return el(
    'section',
    { class: 'too-ustawienia', 'data-testid': 'ekran-ustawien' },
    el('h1', { class: 'too-tytul-ekranu' }, 'Ustawienia'),
    el('h2', { class: 'too-naglowek' }, 'Rdzeń'),
    el('label', { class: 'too-etykieta', for: 'too-adres-ust' }, 'Adres rdzenia'),
    adres,
    zapisz,
    el('p', { class: 'too-pusty' }, `Urządzenie: ${urzadzenie.deviceId ?? 'niesparowane'} · ochrona klucza: ${urzadzenie.ochronaKlucza} · zgoda użytkownika: ${urzadzenie.zgoda}`),
    el('h2', { class: 'too-naglowek' }, 'Poziom autonomii'),
    autonomia,
    el('h2', { class: 'too-naglowek' }, 'System'),
    el('label', { class: 'too-przelacznik' }, autostart, ' Uruchamiaj po zalogowaniu do Windows'),
    el('p', { class: 'too-pusty' }, 'Skróty globalne: Ctrl+Spacja — pomocnik przy kursorze; Ctrl+Alt+Spacja — okno główne.'),
    wynik,
    odlacz,
  );
}

function pasekTytulu(): HTMLElement {
  const min = el('button', { class: 'too-tytul__przycisk', type: 'button', 'aria-label': 'Minimalizuj' }, '–');
  const zamknij = el('button', { class: 'too-tytul__przycisk', type: 'button', 'aria-label': 'Ukryj do zasobnika' }, '×');
  min.addEventListener('click', () => void import('@tauri-apps/api/window').then((m) => m.getCurrentWindow().minimize()));
  zamknij.addEventListener('click', () => void import('@tauri-apps/api/window').then((m) => m.getCurrentWindow().hide()));
  const zakladki = (['rozmowa', 'ustawienia'] as Zakladka[]).map((z) => {
    const b = el('button', { class: 'too-zakladka', type: 'button', role: 'tab', 'aria-selected': String(z === zakladka) }, z === 'rozmowa' ? 'Rozmowa' : 'Ustawienia');
    b.addEventListener('click', () => {
      zakladka = z;
      rysuj();
    });
    return b;
  });
  return el(
    'header',
    { class: 'too-tytul', 'data-tauri-drag-region': '' },
    el('strong', { class: 'too-tytul__nazwa', 'data-tauri-drag-region': '' }, 'Danaco Too'),
    el('div', { role: 'tablist', class: 'too-zakladki' }, ...zakladki),
    el('span', { id: 'too-stan-miejsce' }, tooPasekStanu(stanPolaczenia)),
    min,
    zamknij,
  );
}

function rysuj(): void {
  const sparowane = urzadzenie.sparowane;
  korzen.replaceChildren(
    pasekTytulu(),
    el('main', { class: 'too-glowna' }, !sparowane ? widokParowania() : zakladka === 'ustawienia' ? widokUstawien() : widokRozmowy()),
  );
}

async function start(): Promise<void> {
  sesja?.stop();
  sesja = null;
  urzadzenie = await pobierzStan();
  if (!urzadzenie.sparowane) stanPolaczenia = 'niesparowane';
  if (urzadzenie.sparowane && urzadzenie.coreUrl) {
    sesja = uruchomSesje(urzadzenie.coreUrl, naZdarzenie, naStan);
    try {
      rozmowy = (await api.rozmowy()).items;
      if (!rozmowa.id && rozmowy[0]) await otworzRozmowe(rozmowy[0].conversationId);
      await wczytajDecyzje();
    } catch (e) {
      komunikat = opisBledu(e);
    }
  }
  rysuj();
}

void import('@tauri-apps/api/event').then((m) =>
  m.listen<string>('nawigacja', (e) => {
    if (e.payload === 'ustawienia') {
      zakladka = 'ustawienia';
      rysuj();
    }
  }),
);

void start();
