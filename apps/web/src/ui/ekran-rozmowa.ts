// Ekran rozmowy (makieta too-02 A): wątek, odpowiedź strumieniowana z kursorem laguny, pole wiadomości ze szkła, panel „Teraz”.
import type { OrderInfo } from '@danaco-too/contract';
import type { Dymek } from '../core/rozmowa.ts';
import { esc, ikona, plakietka, dataKrotka } from './html.ts';
import type { Aplikacja } from './typy.ts';

const PODPOWIEDZI = ['Pokaż wszystkich agentów', 'Co mam dziś w kalendarzu?', 'Zapisz do pamięci, że…'];

function dymekHtml(d: Dymek): string {
  if (d.rola === 'user') {
    let status = '';
    if (d.stan === 'wysylanie') status = '<span>wysyłanie…</span>';
    if (d.stan === 'blad') status = `<span>Nie wysłano.</span><button type="button" class="too-btn too-btn--cichy too-btn--maly app-ponow" data-ponow="${esc(d.id)}">Ponów</button>`;
    return `<div class="too-wiad too-wiad--uz" data-dymek="${esc(d.id)}"><div class="too-wiad__dymek">${esc(d.tekst)}<div class="too-wiad__meta">${esc(d.czas)}${status}</div></div></div>`;
  }
  const trwa = d.stan === 'strumien';
  let uwaga = '';
  if (d.stan === 'interrupted') uwaga = '<span>Odpowiedź przerwana.</span>';
  if (d.stan === 'failed') uwaga = `<span class="app-blad-tekst">${ikona('uwaga', true)} Odpowiedź przerwana błędem. Spróbuj ponownie.</span>`;
  const tresc = d.tekst || (d.stan === 'failed' ? '' : '…');
  return `<div class="too-wiad too-wiad--as" data-dymek="${esc(d.id)}"><span class="too-awatar"><img src="/logo/too-sygnet.svg" alt=""></span><div class="too-wiad__dymek"><span class="app-tekst-odpowiedzi${trwa ? ' too-kursor' : ''}">${esc(tresc)}</span><div class="too-wiad__meta"><span>${trwa ? 'pisze…' : esc(d.czas)}</span>${uwaga}</div></div></div>`;
}

export function montujRozmowe(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  const ostatnia = aplikacja.ostatnieRozmowy.find((r) => r.conversationId === aplikacja.rozmowa.rozmowaId);
  korzen.innerHTML = `
    <section class="app-rozmowa" aria-label="Rozmowa">
      <div class="app-rozmowa__glowa"><div><h2 id="tytul-rozmowy">${esc(ostatnia?.title || 'Nowa rozmowa')}</h2><p id="opis-rozmowy"></p></div>
        <div class="app-rozmowa__akcje"><button class="too-btn too-btn--cichy too-btn--ikona too-btn--maly" type="button" data-akcja="nowa" aria-label="Nowa rozmowa" title="Nowa rozmowa">${ikona('plus', true)}</button></div></div>
      <div id="ostrzezenie"></div>
      <div class="app-watek too-watek" role="log" aria-live="polite" aria-label="Rozmowa" id="wat" tabindex="0"></div>
      <div class="app-kompozytor">
        <div class="app-podpowiedzi">${PODPOWIEDZI.map((p) => `<button class="too-chip" type="button" data-podpowiedz="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        <form class="too-kompozytor" id="formularz" autocomplete="off">
          <input id="pole" aria-label="Wiadomość do Too" placeholder="Napisz, co zrobić…" autocomplete="off" enterkeyhint="send">
          <button class="too-mikrofon" type="submit" aria-label="Wyślij" id="wyslij">${ikona('wyslij')}</button>
        </form>
      </div>
    </section>`;
  const wat = korzen.querySelector<HTMLElement>('#wat')!;
  const pole = korzen.querySelector<HTMLInputElement>('#pole')!;
  const formularz = korzen.querySelector<HTMLFormElement>('#formularz')!;
  const ostrzezenie = korzen.querySelector<HTMLElement>('#ostrzezenie')!;
  const opis = korzen.querySelector<HTMLElement>('#opis-rozmowy')!;
  const tytul = korzen.querySelector<HTMLElement>('#tytul-rozmowy')!;

  function rysujStan(): void {
    ostrzezenie.innerHTML = aplikacja.polaczenie === 'offline'
      ? `<div class="app-ostrzezenie"><div class="too-komunikat too-komunikat--blad" role="alert">${ikona('chmura-wyl')}<div><div class="too-komunikat__tytul">Brak połączenia z rdzeniem</div><div class="too-komunikat__opis">Wiadomości zostaną wysłane po powrocie sieci. Łączę ponownie…</div></div></div></div>`
      : '';
    const biezaca = aplikacja.ostatnieRozmowy.find((r) => r.conversationId === aplikacja.rozmowa.rozmowaId);
    tytul.textContent = biezaca?.title || (aplikacja.rozmowa.rozmowaId ? 'Rozmowa' : 'Nowa rozmowa');
    const liczba = aplikacja.rozmowa.dymki.length;
    opis.textContent = liczba === 0 ? 'Zacznij od wiadomości poniżej' : `${liczba} wiadomości${biezaca ? ` · ${dataKrotka(biezaca.updatedAt)}` : ''}`;
  }

  function rysujDymki(): void {
    const przy = wat.scrollHeight - wat.scrollTop - wat.clientHeight < 80;
    const dymki = aplikacja.rozmowa.dymki;
    wat.innerHTML = dymki.length === 0
      ? `<div class="app-pusty">${ikona('rozmowa')}<h3>Zacznij rozmowę</h3><p>Napisz wiadomość poniżej. Odpowiedź pojawia się na bieżąco, w trakcie pisania.</p></div>`
      : dymki.map(dymekHtml).join('');
    if (przy || dymki.length <= 1) wat.scrollTop = wat.scrollHeight;
    rysujStan();
  }

  rysujDymki();
  const wypiszKoperty = aplikacja.nasluchuj((k) => {
    if (k.type === 'chat.chunk' || k.type === 'chat.end' || k.type === 'ui.rozmowa') rysujDymki();
  });
  const wypiszZmiany = aplikacja.naZmianie(rysujStan);

  formularz.addEventListener('submit', (z) => {
    z.preventDefault();
    const tekst = pole.value;
    if (!tekst.trim()) return;
    pole.value = '';
    void aplikacja.wyslijWiadomosc(tekst);
    pole.focus();
  });
  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const ponow = cel.closest<HTMLElement>('[data-ponow]');
    if (ponow) { void aplikacja.ponowWiadomosc(ponow.dataset['ponow']!); return; }
    const podpowiedz = cel.closest<HTMLElement>('[data-podpowiedz]');
    if (podpowiedz) { pole.value = podpowiedz.dataset['podpowiedz']!; pole.focus(); return; }
    if (cel.closest('[data-akcja=nowa]')) { aplikacja.nowaRozmowa(); pole.focus(); }
  });
  pole.focus();
  return () => { wypiszKoperty(); wypiszZmiany(); };
}

/** Panel „Teraz” po prawej (makieta too-02, kom-panel): agenci, rdzeń, karta decyzji. */
export function montujPanelTeraz(aplikacja: Aplikacja, panel: HTMLElement): () => void {
  let zlecenia: OrderInfo[] = [];
  let aktywny = true;
  function rysuj(): void {
    if (!aktywny) return;
    const m = aplikacja.migawka;
    const pracujace = zlecenia.filter((z) => z.state === 'running' || z.state === 'awaiting_decision').slice(0, 4);
    const agenci = pracujace.length === 0
      ? '<div class="too-lista__opis" style="padding:8px 2px">Brak agentów w tle.</div>'
      : pracujace.map((z) => `<div class="too-lista__poz"><span class="too-ikona-tlo${z.state === 'running' ? ' too-ikona-tlo--too' : ''}" style="width:30px;height:30px">${ikona('agent', true)}</span><div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(z.title || z.id)}</div><div class="too-lista__opis">${esc(z.role || '')}</div></div>${z.state === 'awaiting_decision' ? plakietka('decyzja', 'Czeka') : plakietka('too', 'Pracuje')}</div>`).join('');
    const decyzja = m && m.pendingDecisions > 0
      ? `<div class="too-decyzja"><div class="too-nadtytul" style="color:var(--too-decyzja-tekst)">Decyzja</div><div class="too-decyzja__tytul" style="margin:4px 0 10px">${esc(aplikacja.pierwszaDecyzja?.title ?? `Oczekujące: ${m.pendingDecisions}`)}</div><button class="too-btn too-btn--decyzja too-btn--maly" type="button" data-akcja="decyzje">Otwórz</button></div>`
      : '';
    panel.innerHTML = `
      <h3 class="app-panel__tytul">${ikona('too', true)}Teraz</h3>
      <div class="app-mini too-sekwencja"><div class="too-nadtytul">Agenci</div><div class="too-lista">${agenci}</div></div>
      <div class="app-mini"><div class="too-nadtytul" style="margin-bottom:6px">Rdzeń</div><div class="too-lista">
        <div class="too-lista__poz">${ikona('serwer', true)}<span class="too-lista__tytul">Połączenie</span><div class="too-lista__koniec">${aplikacja.polaczenie === 'ok' ? plakietka('ok', 'OK') : aplikacja.polaczenie === 'laczenie' ? plakietka('akcent', 'Łączenie') : plakietka('blad', 'Offline')}</div></div>
        <div class="too-lista__poz"><span class="too-lista__tytul">Wersja</span><div class="too-lista__koniec too-num">${esc(aplikacja.wersjaRdzenia || '–')}</div></div>
        <div class="too-lista__poz"><span class="too-lista__tytul">Rozmowy</span><div class="too-lista__koniec too-num">${m ? m.conversations : '–'}</div></div></div></div>
      ${decyzja}`;
    panel.querySelector('[data-akcja=decyzje]')?.addEventListener('click', () => aplikacja.idz('decyzje'));
  }
  async function wczytaj(): Promise<void> {
    try { zlecenia = (await aplikacja.klient.zlecenia()).items; } catch { zlecenia = []; }
    rysuj();
  }
  rysuj();
  void wczytaj();
  const wypiszZmiany = aplikacja.naZmianie(rysuj);
  const wypiszKoperty = aplikacja.nasluchuj((k) => { if (k.type === 'agents.state' || k.type === 'decisions.pending') void wczytaj(); });
  return () => { aktywny = false; wypiszZmiany(); wypiszKoperty(); };
}
