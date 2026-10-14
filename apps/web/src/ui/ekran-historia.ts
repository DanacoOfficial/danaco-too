// Historia rozmów: lista z rdzenia (GET /api/rozmowy), otwarcie wybranej rozmowy.
import { BladRdzenia } from '../core/klient.ts';
import { dataKrotka, esc, ikona } from './html.ts';
import type { Aplikacja } from './typy.ts';

export function montujHistorie(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-nag"><h2>Historia rozmów</h2>
      <button class="too-btn too-btn--ik too-btn--duch" type="button" data-akcja="odswiez" aria-label="Odśwież listę" title="Odśwież">${ikona('cofnij')}</button>
      <button class="too-btn too-btn--ik too-btn--duch" type="button" data-akcja="nowa" aria-label="Nowa rozmowa" title="Nowa rozmowa">${ikona('plus')}</button></div>
    <div class="too-lista-przewijana" id="zawartosc" aria-live="polite" aria-busy="true"></div>`;
  const zawartosc = korzen.querySelector<HTMLElement>('#zawartosc')!;
  let aktywny = true;

  async function wczytaj(): Promise<void> {
    zawartosc.setAttribute('aria-busy', 'true');
    zawartosc.innerHTML = '<div class="too-tresc"><div class="too-szk" style="width:70%"></div><div class="too-szk" style="width:50%"></div><div class="too-szk" style="width:60%"></div></div>';
    try {
      const wynik = await aplikacja.klient.rozmowy(100);
      if (!aktywny) return;
      if (wynik.items.length === 0) {
        zawartosc.innerHTML = `<div class="too-tresc"><div class="too-pusty">${ikona('czat')}<b>Brak rozmów</b><span>Zacznij pierwszą rozmowę — pojawi się tutaj.</span><button class="too-btn too-btn--glowny" data-akcja="nowa">Nowa rozmowa</button></div></div>`;
      } else {
        zawartosc.innerHTML = `<div class="too-lista" role="list">${wynik.items.map((r) => `
          <button type="button" class="too-wiersz" role="listitem" data-id="${esc(r.conversationId)}"${aplikacja.rozmowa.rozmowaId === r.conversationId ? ' aria-current="true"' : ''}>
            <span class="too-ik">${ikona('czat')}</span>
            <span class="too-wt"><b>${esc(r.title || 'Rozmowa bez tytułu')}</b><small>Ostatnia zmiana: ${esc(dataKrotka(r.updatedAt))}</small></span>
            ${ikona('prawo', true)}</button>`).join('')}</div>`;
      }
    } catch (blad) {
      if (!aktywny) return;
      const offline = blad instanceof BladRdzenia && blad.offline;
      zawartosc.innerHTML = `<div class="too-tresc"><div class="too-blad" role="alert">${ikona('uwaga')}<div>${offline ? 'Brak połączenia z rdzeniem' : esc(blad instanceof Error ? blad.message : 'Nie udało się pobrać historii')}<br><span>${offline ? 'Historia pojawi się po powrocie sieci.' : 'Spróbuj ponownie za chwilę.'}</span></div></div><button class="too-btn" data-akcja="odswiez">Spróbuj ponownie</button></div>`;
    } finally {
      zawartosc.setAttribute('aria-busy', 'false');
    }
  }

  korzen.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const wiersz = cel.closest<HTMLElement>('[data-id]');
    if (wiersz) {
      void aplikacja.otworzRozmowe(wiersz.dataset['id']!).then(() => aplikacja.idz('rozmowa'))
        .catch(() => aplikacja.toast('Nie udało się otworzyć rozmowy.', 'blad'));
      return;
    }
    const akcja = cel.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    if (akcja === 'nowa') { aplikacja.nowaRozmowa(); aplikacja.idz('rozmowa'); }
    if (akcja === 'odswiez') void wczytaj();
  });
  void wczytaj();
  return () => { aktywny = false; };
}
