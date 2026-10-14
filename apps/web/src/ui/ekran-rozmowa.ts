// Ekran rozmowy (makieta too-02 A): dymki, odpowiedź strumieniowa, pasek wiadomości, stan offline.
import type { Dymek } from '../core/rozmowa.ts';
import { esc, ikona, plakietka } from './html.ts';
import type { Aplikacja } from './typy.ts';

function dymekHtml(d: Dymek): string {
  if (d.rola === 'user') {
    let status = '';
    if (d.stan === 'wysylanie') status = ' · wysyłanie…';
    return `<div class="too-banka too-banka--uz" data-dymek="${esc(d.id)}">${esc(d.tekst)}<span class="too-mala">${esc(d.czas)}${status}${
      d.stan === 'blad'
        ? ` · <b>Nie wysłano.</b> <button type="button" class="too-btn too-btn--duch too-btn--mini" data-ponow="${esc(d.id)}">Ponów</button>`
        : ''
    }</span></div>`;
  }
  const trwa = d.stan === 'strumien';
  let uwaga = '';
  if (d.stan === 'interrupted') uwaga = '<span class="too-mala">Odpowiedź przerwana.</span>';
  if (d.stan === 'failed') uwaga = `<span class="too-mala too-mala--blad">${ikona('uwaga', true)} Odpowiedź przerwana błędem. Spróbuj ponownie.</span>`;
  const tresc = d.tekst || (d.stan === 'failed' ? '' : '…');
  return `<div class="too-banka too-banka--as" data-dymek="${esc(d.id)}"><span class="too-awatar">${ikona('asystent')}</span><div class="too-as-tresc"><div class="too-nadawca"><b>Too</b><span class="too-mala">${trwa ? 'pisze…' : esc(d.czas)}</span></div><span class="too-as-tekst ${trwa ? 'too-kursor' : ''}">${esc(tresc)}</span>${uwaga}</div></div>`;
}

export function montujRozmowe(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-nag"><h2>Rozmowa</h2><span id="plak-stan" hidden></span>
      <button class="too-btn too-btn--ik too-btn--duch" type="button" data-akcja="nowa" aria-label="Nowa rozmowa" title="Nowa rozmowa">${ikona('plus')}</button></div>
    <div id="ostrzezenie"></div>
    <div class="too-wat" role="log" aria-live="polite" aria-label="Rozmowa" id="wat" tabindex="0"></div>
    <form class="too-pasek too-pasek--pc" id="formularz" autocomplete="off">
      <input class="too-pole" id="pole" aria-label="Wiadomość" placeholder="Napisz do asystenta" autocomplete="off" enterkeyhint="send">
      <button class="too-btn too-btn--glowny too-btn--ik" type="submit" aria-label="Wyślij" id="wyslij">${ikona('send')}</button>
    </form>`;
  const wat = korzen.querySelector<HTMLElement>('#wat')!;
  const pole = korzen.querySelector<HTMLInputElement>('#pole')!;
  const formularz = korzen.querySelector<HTMLFormElement>('#formularz')!;
  const ostrzezenie = korzen.querySelector<HTMLElement>('#ostrzezenie')!;
  const plak = korzen.querySelector<HTMLElement>('#plak-stan')!;

  function rysujStan(): void {
    plak.innerHTML = aplikacja.polaczenie === 'ok'
      ? plakietka('ok', 'ok', 'Połączono')
      : aplikacja.polaczenie === 'laczenie' ? plakietka('info', 'wifi', 'Łączenie…') : plakietka('uwaga', 'wifi', 'Offline');
    ostrzezenie.innerHTML = aplikacja.polaczenie === 'offline'
      ? `<div class="too-tresc" style="padding-bottom:0"><div class="too-blad" role="alert">${ikona('uwaga')}<div>Brak połączenia z rdzeniem<br><span>Wiadomości zostaną wysłane po powrocie sieci. Łączę ponownie…</span></div></div></div>`
      : '';
  }

  let zaladowano = false;
  function rysujDymki(): void {
    const przy = wat.scrollHeight - wat.scrollTop - wat.clientHeight < 80;
    const dymki = aplikacja.rozmowa.dymki;
    if (dymki.length === 0) {
      wat.innerHTML = zaladowano || !aplikacja.rozmowa.rozmowaId
        ? `<div class="too-pusty">${ikona('czat')}<b>Zacznij rozmowę</b><span>Napisz wiadomość poniżej. Odpowiedź pojawia się na bieżąco, w trakcie pisania.</span></div>`
        : '<div class="too-szk" style="width:60%"></div><div class="too-szk" style="width:40%"></div>';
    } else {
      wat.innerHTML = dymki.map(dymekHtml).join('');
    }
    if (przy || dymki.length <= 1) wat.scrollTop = wat.scrollHeight;
  }

  rysujStan();
  zaladowano = true;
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
  korzen.querySelector('[data-akcja=nowa]')!.addEventListener('click', () => { aplikacja.nowaRozmowa(); pole.focus(); });
  wat.addEventListener('click', (z) => {
    const przycisk = (z.target as HTMLElement).closest<HTMLElement>('[data-ponow]');
    if (przycisk) void aplikacja.ponowWiadomosc(przycisk.dataset['ponow']!);
  });
  pole.focus();
  return () => { wypiszKoperty(); wypiszZmiany(); };
}
