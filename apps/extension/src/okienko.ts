// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Okienko akcji „Dziś”: data i powitanie, terminy dnia, liczby z rdzenia (decyzje, zatwierdzenia, poczta, agenci)
// i dwa przejścia: rozmowa w panelu oraz „zapytaj o tę stronę” (odczyt karty dzięki activeTab z kliknięcia ikony).
import type { ContextSnapshot, SystemSnapshot } from '@danaco-too/contract';
import { h, ikona, komunikat, plakietka, wyczysc } from './lib/dom.ts';
import { dataSlownie, godzina, kiedy, odmiana, powitanie, terminyDnia, zakresDoby, type Termin } from './lib/dzis.ts';
import { aktywnaKarta, otworzPanel, wczytajMotyw, zastosujMotyw } from './lib/przegladarka.ts';
import { BladRdzenia, ustawTozsamosc, utworzKlienta, wczytajTozsamosc } from './lib/sesja.ts';
import { hostRdzenia } from './lib/srodowisko.ts';
import { zlecZapytanie } from './lib/zlecenie.ts';

const klient = utworzKlienta();
const korzen = document.getElementById('aplikacja')!;
let oknoId: number | undefined;

function glowa(): HTMLElement {
  const teraz = new Date();
  return h('header', { class: 'dzis__glowa' },
    h('div', { class: 'dzis__znak' }, h('img', { src: 'wyglad/sygnet.svg', alt: '', width: '28', height: '28' }), h('span', {}, 'Danaco Too')),
    h('p', { class: 'nadtytul' }, `${powitanie(teraz)} · dziś`),
    h('h1', { class: 'dzis__data' }, dataSlownie(teraz)));
}

function akcje(zalogowany: boolean): HTMLElement {
  const otworz = h('button', { class: 'btn btn--glowny btn--pelny', type: 'button', id: 'otworz-rozmowe' }, ikona('rozmowa', true), zalogowany ? 'Otwórz rozmowę' : 'Zaloguj się w panelu');
  otworz.addEventListener('click', () => { void otworzPanel(oknoId).then(() => window.close()); });
  if (!zalogowany) return h('div', { class: 'dzis__akcje' }, otworz);
  const strona = h('button', { class: 'btn btn--wtorny btn--pelny', type: 'button', id: 'zapytaj-strone' }, ikona('przegladarka', true), 'Zapytaj o tę stronę');
  strona.addEventListener('click', () => {
    const panel = otworzPanel(oknoId); // synchronicznie w geście kliknięcia
    void aktywnaKarta().then((karta) => zlecZapytanie(karta, 'okienko')).then(() => panel).then(() => window.close());
  });
  return h('div', { class: 'dzis__akcje' }, otworz, strona,
    h('p', { class: 'dzis__skroty' }, h('kbd', {}, 'Alt+Shift+O'), ' panel · ', h('kbd', {}, 'Alt+Shift+Y'), ' ta strona'));
}

function kafel(wartosc: number | string, opis: string, plak: HTMLElement): HTMLElement {
  return h('div', { class: 'kafel' }, plak, h('span', { class: 'kafel__wartosc' }, String(wartosc)), h('span', { class: 'kafel__opis' }, opis));
}

function terminHtml(t: Termin): HTMLElement {
  const k = kiedy(t);
  return h('li', { class: `termin${k === 'trwa' ? ' termin--teraz' : k === 'minęło' ? ' termin--minelo' : ''}` },
    h('span', { class: 'termin__godz num' }, t.allDay ? 'cały dzień' : godzina(t.start)),
    h('span', { class: 'termin__tytul ucinaj' }, t.summary || 'Wydarzenie bez tytułu'),
    h('span', { class: 'termin__kiedy' }, k));
}

function szkielet(): HTMLElement {
  return h('div', { class: 'szkielet', 'aria-hidden': 'true' }, h('span', {}), h('span', {}), h('span', {}));
}

async function wczytajDzien(cialo: HTMLElement): Promise<void> {
  const teraz = new Date();
  const zakres = zakresDoby(teraz);
  try {
    const [kontekst, kalendarz, stan] = await Promise.all([
      klient.zadanie<ContextSnapshot>('GET', '/api/kontekst'),
      klient.zadanie<{ items: Termin[] }>('GET', `/api/kalendarz?od=${encodeURIComponent(zakres.od)}&do=${encodeURIComponent(zakres.do)}&limit=20`).catch(() => ({ items: [] as Termin[] })),
      klient.stan().catch(() => null as SystemSnapshot | null),
    ]);
    const kal = (kontekst.calendar ?? {}) as { now?: Termin[]; next24h?: Termin[] };
    const terminy = terminyDnia([kal.now ?? [], kal.next24h ?? [], kalendarz.items ?? []], teraz);
    const nieprz = (kontekst.unread ?? {}) as { mail?: number; urgentMail?: unknown[] };
    const pilne = Array.isArray(nieprz.urgentMail) ? nieprz.urgentMail.length : 0;
    const agenci = stan?.activeAgents ?? 0;
    const pozostale = terminy.filter((t) => kiedy(t, teraz) !== 'minęło').length;
    const zdanie = terminy.length === 0
      ? 'Dziś nie masz nic w kalendarzu.'
      : `Dziś ${terminy.length} ${odmiana(terminy.length, 'termin', 'terminy', 'terminów')}${pozostale < terminy.length ? `, przed Tobą ${pozostale}` : ''}.`;
    wyczysc(cialo,
      h('p', { class: 'dzis__zdanie' }, zdanie),
      h('section', { 'aria-labelledby': 'kal-tytul', class: 'dzis__sekcja' },
        h('h2', { id: 'kal-tytul' }, ikona('kalendarz', true), 'Kalendarz'),
        terminy.length ? h('ul', { class: 'terminy' }, ...terminy.slice(0, 6).map(terminHtml)) : h('p', { class: 'dzis__pusto' }, 'Brak wydarzeń na dziś.')),
      h('div', { class: 'kafle' },
        kafel(kontekst.openDecisions, odmiana(kontekst.openDecisions, 'decyzja', 'decyzje', 'decyzji'), kontekst.openDecisions > 0 ? plakietka('decyzja', 'Czeka') : plakietka('ok', 'Brak')),
        kafel(kontekst.pendingApprovals, 'do zatwierdzenia', kontekst.pendingApprovals > 0 ? plakietka('uwaga', 'Czeka') : plakietka('ok', 'Brak')),
        kafel(Number(nieprz.mail ?? 0), 'poczta nieprzeczytana', pilne > 0 ? plakietka('uwaga', `${pilne} ${odmiana(pilne, 'pilna', 'pilne', 'pilnych')}`) : plakietka('', 'Poczta')),
        kafel(agenci, odmiana(agenci, 'agent w tle', 'agentów w tle', 'agentów w tle'), agenci > 0 ? plakietka('too', 'W pracy') : plakietka('', 'Bez zadań'))),
      h('p', { class: 'dzis__stopka' }, `Stan z ${godzina(kontekst.generatedAt)} · ${hostRdzenia()}`));
  } catch (e) {
    wyczysc(cialo, e instanceof BladRdzenia && !e.offline
      ? komunikat('blad', 'Rdzeń odrzucił żądanie', `${e.message} (${e.kod})`)
      : komunikat('blad', 'Brak połączenia z serwerem', `Nie można pobrać dzisiejszego dnia z ${hostRdzenia()}.`));
  }
}

async function start(): Promise<void> {
  zastosujMotyw(await wczytajMotyw());
  oknoId = (await chrome.windows.getCurrent().catch(() => undefined))?.id;
  const t = await wczytajTozsamosc();
  if (!t) {
    wyczysc(korzen, glowa(),
      h('div', { class: 'dzis__cialo' }, komunikat('info', 'Nie jesteś zalogowany', 'Zaloguj się w panelu bocznym kodem jednorazowym, aby zobaczyć kalendarz, decyzje i pocztę z dzisiejszego dnia.')),
      akcje(false));
    return;
  }
  ustawTozsamosc(klient, t);
  const cialo = h('div', { class: 'dzis__cialo', 'aria-live': 'polite' }, szkielet());
  wyczysc(korzen, glowa(), cialo, akcje(true));
  await wczytajDzien(cialo);
}

void start();
