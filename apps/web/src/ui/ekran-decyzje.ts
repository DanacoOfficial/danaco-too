// Decyzje i agenci (widok): decyzje oczekujące/rozstrzygnięte z rdzenia, zlecenia agentów w tle. Rozstrzyga Danaco Official w sesji.
import type { DecisionInfo, DecisionShown, OrderInfo } from '@danaco-too/contract';
import { BladRdzenia } from '../core/klient.ts';
import { dataKrotka, esc, ikona, plakietka } from './html.ts';
import type { Aplikacja } from './typy.ts';

type Zakladka = 'oczekujace' | 'rozstrzygniete' | 'agenci';

const STANY_ZLECEN: Record<string, { tekst: string; rodzaj: 'ok' | 'uwaga' | 'info' | '' | 'blad' }> = {
  running: { tekst: 'Pracuje', rodzaj: 'info' },
  queued: { tekst: 'W kolejce', rodzaj: '' },
  awaiting_decision: { tekst: 'Czeka na decyzję', rodzaj: 'uwaga' },
  completed: { tekst: 'Zakończone', rodzaj: 'ok' },
  failed: { tekst: 'Błąd', rodzaj: 'blad' },
  cancelled: { tekst: 'Anulowane', rodzaj: '' },
};

function plakietkaZlecenia(stan: string): string {
  const opis = STANY_ZLECEN[stan] ?? { tekst: stan, rodzaj: '' as const };
  const rodzaj = opis.rodzaj === 'blad' ? '' : opis.rodzaj;
  return opis.rodzaj === 'blad'
    ? `<span class="too-plak too-plak--blad">${ikona('uwaga')}${esc(opis.tekst)}</span>`
    : plakietka(rodzaj, '', opis.tekst);
}

function kartaDecyzji(d: DecisionInfo, pokazano?: DecisionShown): string {
  const oczekuje = d.state === 'pending';
  const meta = [d.account, d.place, d.pointNr ? `punkt ${d.pointNr}` : ''].filter(Boolean).join(' · ');
  return `<article class="too-karta${oczekuje ? ' too-dec' : ''}" data-decyzja="${esc(d.id)}">
    <div class="too-rzad too-rzad--r"><h3>${esc(d.title)}</h3>
      ${oczekuje ? plakietka('', '', 'Oczekuje').replace('too-plak"', 'too-plak too-plak--dec"') : d.state === 'withdrawn' ? plakietka('', '', 'Wycofana') : plakietka('ok', 'ok', 'Rozstrzygnięta')}</div>
    <p>${esc(d.summary)}</p>
    <div class="too-rzad"><span class="too-mala">${esc(meta)}${meta ? ' · ' : ''}${esc(dataKrotka(d.firstSeenAt))}</span>
      ${d.irreversible ? `<span class="too-plak too-plak--blad">${ikona('uwaga')}Nieodwracalna</span>` : ''}</div>
    ${oczekuje ? `<div class="too-rzad"><button class="too-btn too-btn--decyzja" type="button" data-pokaz="${esc(d.id)}">${ikona('decyzja', true)}Pokaż w sesji</button></div>` : ''}
    ${pokazano ? `<div class="too-karta" role="status"><h3>Rozstrzygnij w sesji Danaco Official</h3>
      <p>Decyzje zatwierdza Danaco Official w oknie sesji${pokazano.place ? ` <b>${esc(pokazano.place)}</b>` : ''}. Wpisz tam polecenie:</p>
      <code class="too-mono too-polecenie" id="polecenie-${esc(d.id)}">${esc(pokazano.instruction)}</code>
      <div class="too-rzad"><button class="too-btn" type="button" data-kopiuj="polecenie-${esc(d.id)}">${ikona('kopiuj', true)}Kopiuj polecenie</button></div></div>` : ''}
  </article>`;
}

function kartaZlecenia(z: OrderInfo): string {
  return `<article class="too-karta"><div class="too-rzad too-rzad--r"><h3>${ikona('agent', true)} ${esc(z.title || z.id)}</h3>${plakietkaZlecenia(z.state)}</div>
    <div class="too-met"><span>Rola</span><b>${esc(z.role || '–')}</b></div>
    ${typeof z.costUsd === 'number' ? `<div class="too-met"><span>Koszt</span><b>${z.costUsd.toFixed(2).replace('.', ',')} USD</b></div>` : ''}</article>`;
}

export function montujDecyzje(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-nag"><h2>Decyzje i agenci</h2>
      <button class="too-btn too-btn--ik too-btn--duch" type="button" data-akcja="odswiez" aria-label="Odśwież z eksportu sesji" title="Odśwież">${ikona('cofnij')}</button></div>
    <div class="too-tab" role="tablist" aria-label="Widok">
      <button role="tab" id="tab-oczekujace" aria-selected="true" aria-controls="panel" data-tab="oczekujace">Oczekujące</button>
      <button role="tab" id="tab-rozstrzygniete" aria-selected="false" aria-controls="panel" data-tab="rozstrzygniete" tabindex="-1">Rozstrzygnięte</button>
      <button role="tab" id="tab-agenci" aria-selected="false" aria-controls="panel" data-tab="agenci" tabindex="-1">Agenci</button></div>
    <div class="too-tresc" id="panel" role="tabpanel" aria-live="polite" aria-busy="true"></div>`;
  const panel = korzen.querySelector<HTMLElement>('#panel')!;
  let zakladka: Zakladka = 'oczekujace';
  let decyzje: DecisionInfo[] = [];
  let zlecenia: OrderInfo[] = [];
  const pokazane = new Map<string, DecisionShown>();
  let aktywny = true;

  function rysuj(): void {
    if (!aktywny) return;
    if (zakladka === 'agenci') {
      panel.innerHTML = zlecenia.length === 0
        ? `<div class="too-pusty">${ikona('agent')}<b>Brak zleceń agentów</b><span>Gdy agenci w tle dostaną zadania, pojawią się tutaj.</span></div>`
        : zlecenia.map(kartaZlecenia).join('');
      return;
    }
    const lista = decyzje.filter((d) => (zakladka === 'oczekujace' ? d.state === 'pending' : d.state !== 'pending'));
    panel.innerHTML = lista.length === 0
      ? `<div class="too-pusty">${ikona('decyzja')}<b>${zakladka === 'oczekujace' ? 'Brak decyzji do podjęcia' : 'Brak rozstrzygniętych decyzji'}</b><span>${zakladka === 'oczekujace' ? 'Nowe decyzje z sesji administracyjnych pojawią się tutaj i w powiadomieniu.' : 'Historia pojawi się po pierwszych rozstrzygnięciach.'}</span></div>`
      : lista.map((d) => kartaDecyzji(d, pokazane.get(d.id))).join('');
  }

  async function wczytaj(odswiez = false): Promise<void> {
    panel.setAttribute('aria-busy', 'true');
    panel.innerHTML = '<div class="too-szk" style="width:70%"></div><div class="too-szk" style="width:50%"></div><div class="too-szk" style="width:60%"></div>';
    try {
      const [d, z] = await Promise.all([odswiez ? aplikacja.klient.odswiezDecyzje() : aplikacja.klient.decyzje(), aplikacja.klient.zlecenia()]);
      decyzje = d.items;
      zlecenia = z.items;
      rysuj();
    } catch (blad) {
      const offline = blad instanceof BladRdzenia && blad.offline;
      panel.innerHTML = `<div class="too-blad" role="alert">${ikona('uwaga')}<div>${offline ? 'Brak połączenia z rdzeniem' : esc(blad instanceof Error ? blad.message : 'Nie udało się pobrać decyzji')}<br><span>${offline ? 'Dane pojawią się po powrocie sieci.' : 'Spróbuj ponownie za chwilę.'}</span></div></div><div><button class="too-btn" data-akcja="odswiez">Spróbuj ponownie</button></div>`;
    } finally {
      panel.setAttribute('aria-busy', 'false');
    }
  }

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const tab = cel.closest<HTMLElement>('[data-tab]');
    if (tab) {
      zakladka = tab.dataset['tab'] as Zakladka;
      for (const t of korzen.querySelectorAll<HTMLElement>('[role=tab]')) {
        const wybrana = t === tab;
        t.setAttribute('aria-selected', String(wybrana));
        t.tabIndex = wybrana ? 0 : -1;
      }
      rysuj();
      return;
    }
    const pokaz = cel.closest<HTMLElement>('[data-pokaz]');
    if (pokaz) {
      const id = pokaz.dataset['pokaz']!;
      void aplikacja.klient.pokazWSesji(id).then((w) => { pokazane.set(id, w); rysuj(); })
        .catch((e) => aplikacja.toast(e instanceof Error ? e.message : 'Nie udało się pobrać polecenia.', 'blad'));
      return;
    }
    const kopiuj = cel.closest<HTMLElement>('[data-kopiuj]');
    if (kopiuj) {
      const tekst = document.getElementById(kopiuj.dataset['kopiuj']!)?.textContent ?? '';
      void navigator.clipboard?.writeText(tekst).then(() => aplikacja.toast('Skopiowano polecenie.'), () => aplikacja.toast('Nie udało się skopiować — zaznacz tekst ręcznie.', 'blad'));
      return;
    }
    if (cel.closest('[data-akcja=odswiez]')) void wczytaj(true);
  });
  korzen.addEventListener('keydown', (z) => {
    const t = z.target as HTMLElement;
    if (t.getAttribute('role') !== 'tab' || (z.key !== 'ArrowRight' && z.key !== 'ArrowLeft')) return;
    const taby = [...korzen.querySelectorAll<HTMLElement>('[role=tab]')];
    const nastepny = taby[(taby.indexOf(t) + (z.key === 'ArrowRight' ? 1 : -1) + taby.length) % taby.length]!;
    nastepny.focus();
    nastepny.click();
  });

  const wypisz = aplikacja.nasluchuj((k) => {
    if (k.type === 'decisions.pending' || k.type === 'agents.state') void wczytaj();
  });
  void wczytaj();
  return () => { aktywny = false; wypisz(); };
}
