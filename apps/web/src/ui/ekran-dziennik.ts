// Dziennik działań: wpisy audytu rdzenia (GET /api/audyt) — kto, co, kiedy, skutek; bez treści wiadomości.
import { BladRdzenia } from '../core/klient.ts';
import { dataKrotka, esc, ikona } from './html.ts';
import type { Aplikacja } from './typy.ts';

export function montujDziennik(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-nag"><h2>Dziennik działań</h2>
      <button class="too-btn too-btn--ik too-btn--duch" type="button" data-akcja="odswiez" aria-label="Odśwież dziennik" title="Odśwież">${ikona('cofnij')}</button></div>
    <div class="too-lista-przewijana" id="zawartosc" aria-live="polite" aria-busy="true"></div>`;
  const zawartosc = korzen.querySelector<HTMLElement>('#zawartosc')!;
  let aktywny = true;

  async function wczytaj(): Promise<void> {
    zawartosc.setAttribute('aria-busy', 'true');
    zawartosc.innerHTML = '<div class="too-tresc"><div class="too-szk" style="width:70%"></div><div class="too-szk" style="width:50%"></div></div>';
    try {
      const wynik = await aplikacja.klient.audyt(100);
      if (!aktywny) return;
      zawartosc.innerHTML = wynik.items.length === 0
        ? `<div class="too-tresc"><div class="too-pusty">${ikona('lista')}<b>Dziennik jest pusty</b><span>Działania pojawią się tutaj po pierwszych poleceniach.</span></div></div>`
        : wynik.items.map((w) => `<div class="too-dz"><time datetime="${esc(w.ts)}">${esc(dataKrotka(w.ts))}</time>
            <b>${esc(w.action)}</b><span class="too-plak ${w.result === 'ok' ? 'too-plak--ok' : 'too-plak--blad'}">${esc(w.result === 'ok' ? 'OK' : w.result)}</span>
            <small>${esc(w.actor)} · poziom: ${esc(w.level)}</small></div>`).join('');
    } catch (blad) {
      if (!aktywny) return;
      const offline = blad instanceof BladRdzenia && blad.offline;
      zawartosc.innerHTML = `<div class="too-tresc"><div class="too-blad" role="alert">${ikona('uwaga')}<div>${offline ? 'Brak połączenia z rdzeniem' : esc(blad instanceof Error ? blad.message : 'Nie udało się pobrać dziennika')}<br><span>Spróbuj ponownie za chwilę.</span></div></div><div><button class="too-btn" data-akcja="odswiez">Spróbuj ponownie</button></div></div>`;
    } finally {
      zawartosc.setAttribute('aria-busy', 'false');
    }
  }
  korzen.addEventListener('click', (z) => { if ((z.target as HTMLElement).closest('[data-akcja=odswiez]')) void wczytaj(); });
  void wczytaj();
  return () => { aktywny = false; };
}
