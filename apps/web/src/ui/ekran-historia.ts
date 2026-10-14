// Historia rozmów: lista z rdzenia (GET /api/rozmowy), otwarcie wybranej rozmowy.
import { BladRdzenia } from '../core/klient.ts';
import { czasWzgledny, esc, ikona, komunikatBledu, stanPusty, stanSzkieletu } from './html.ts';
import type { Aplikacja } from './typy.ts';

export function montujHistorie(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>Historia rozmów</h2><div class="too-ekran-glowa__koniec">
      <button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" aria-label="Odśwież listę">Odśwież</button>
      <button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="nowa">${ikona('plus', true)}Nowa rozmowa</button></div></div>
    <div class="app-tresc" id="zawartosc" aria-live="polite" aria-busy="true"></div>`;
  const zawartosc = korzen.querySelector<HTMLElement>('#zawartosc')!;
  let aktywny = true;

  async function wczytaj(): Promise<void> {
    zawartosc.setAttribute('aria-busy', 'true');
    zawartosc.innerHTML = stanSzkieletu();
    try {
      const wynik = await aplikacja.klient.rozmowy(100);
      if (!aktywny) return;
      zawartosc.innerHTML = wynik.items.length === 0
        ? stanPusty('rozmowa', 'Brak rozmów', 'Zacznij pierwszą rozmowę — pojawi się tutaj.')
        : `<div class="too-karta app-karta-lista"><div class="too-lista" role="list">${wynik.items.map((r) => `
          <button type="button" class="too-lista__poz app-wiersz" role="listitem" data-id="${esc(r.conversationId)}"${aplikacja.rozmowa.rozmowaId === r.conversationId ? ' aria-current="true"' : ''}>
            <span class="too-ikona-tlo">${ikona('rozmowa')}</span>
            <span style="flex:1;min-width:0;text-align:left"><span class="too-lista__tytul app-ucinaj" style="display:block">${esc(r.title || 'Rozmowa bez tytułu')}</span><span class="too-lista__opis">Ostatnia zmiana: ${esc(czasWzgledny(r.updatedAt))}</span></span>
            ${ikona('strzalka', true)}</button>`).join('')}</div></div>`;
    } catch (blad) {
      if (!aktywny) return;
      const offline = blad instanceof BladRdzenia && blad.offline;
      zawartosc.innerHTML = komunikatBledu(offline ? 'Brak połączenia z rdzeniem' : (blad instanceof Error ? blad.message : 'Nie udało się pobrać historii'),
        offline ? 'Historia pojawi się po powrocie sieci.' : 'Spróbuj ponownie za chwilę.', 'odswiez');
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
