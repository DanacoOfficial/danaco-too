// Aplikacje: wersje testowe do pobrania (Android, Windows, rozszerzenie przeglądarki) z /releases/latest.json.
import { esc, ikona } from './html.ts';
import type { Aplikacja } from './typy.ts';

export interface PlikWydania {
  nazwa: string;
  wersja: string;
  plik: string;
  opis?: string;
  rozmiar?: number;
  sha256?: string;
}

const OPISY: Record<string, string> = {
  android: 'Instalacja ręczna APK (wersja testowa, niepodpisana kluczem sklepu). Wymaga zgody na instalację z nieznanych źródeł.',
  windows: 'Instalator NSIS (niepodpisany). Windows może pokazać ostrzeżenie SmartScreen — „Więcej informacji → Uruchom mimo to”.',
  rozszerzenie: 'Paczka ZIP rozszerzenia: rozpakuj i wczytaj jako rozpakowane rozszerzenie w trybie programisty.',
};

export function opisPliku(p: PlikWydania): string {
  if (p.opis) return p.opis;
  const n = p.nazwa.toLowerCase();
  return n.includes('android') ? OPISY['android']! : n.includes('windows') ? OPISY['windows']! : n.includes('rozszerz') || n.includes('extension') ? OPISY['rozszerzenie']! : 'Wersja testowa.';
}

export function formatRozmiaru(bajty?: number): string {
  if (!bajty) return '';
  return bajty >= 1_048_576 ? `${(bajty / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bajty / 1024))} KB`;
}

export function poprawnaListaWydan(dane: unknown): PlikWydania[] {
  const lista = (dane as { pliki?: unknown })?.pliki;
  if (!Array.isArray(lista)) throw new Error('Nieprawidłowy format listy wydań.');
  return lista.filter((p): p is PlikWydania => !!p && typeof p.nazwa === 'string' && typeof p.plik === 'string' && typeof p.wersja === 'string'
    && /^[A-Za-z0-9._-]+$/.test(p.plik));
}

export function montujAplikacje(_aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-nag"><h2>Aplikacje</h2></div>
    <div class="too-tresc" id="aplikacje" aria-live="polite" aria-busy="true"><div class="too-szk" style="width:60%"></div><div class="too-szk" style="width:45%"></div></div>`;
  const kontener = korzen.querySelector<HTMLElement>('#aplikacje')!;
  let aktywny = true;
  async function wczytaj(): Promise<void> {
    try {
      const odp = await fetch('/releases/latest.json', { cache: 'no-cache' });
      if (!odp.ok) throw new Error(odp.status === 404 ? 'brak' : `HTTP ${odp.status}`);
      const pliki = poprawnaListaWydan(await odp.json());
      if (!aktywny) return;
      kontener.innerHTML = pliki.length === 0
        ? `<div class="too-pusty">${ikona('pobierz')}<b>Brak wersji testowych</b><span>Wersje testowe pojawią się tutaj po opublikowaniu.</span></div>`
        : `<p class="too-mala">Wersje testowe — mogą zawierać błędy. Pobieranie z tego samego serwera co aplikacja.</p>${pliki.map((p) => `
          <article class="too-karta"><div class="too-rzad too-rzad--r"><h3>${ikona('pobierz', true)} ${esc(p.nazwa)}</h3><span class="too-plak too-plak--info">${esc(p.wersja)}</span></div>
            <p>${esc(opisPliku(p))}</p>
            <div class="too-rzad"><a class="too-btn too-btn--glowny" href="/releases/${encodeURIComponent(p.plik)}" download>${ikona('pobierz', true)}Pobierz${p.rozmiar ? ` (${esc(formatRozmiaru(p.rozmiar))})` : ''}</a>
              <span class="too-mala too-mono">${esc(p.plik)}</span></div>
            ${p.sha256 ? `<small>SHA-256: <span class="too-mono">${esc(p.sha256)}</span></small>` : ''}</article>`).join('')}`;
    } catch (blad) {
      if (!aktywny) return;
      const brak = blad instanceof Error && blad.message === 'brak';
      kontener.innerHTML = `<div class="too-pusty">${ikona('pobierz')}<b>${brak ? 'Brak opublikowanych wersji' : 'Nie udało się pobrać listy'}</b><span>${brak ? 'Wersje testowe nie zostały jeszcze opublikowane.' : 'Sprawdź połączenie i spróbuj ponownie.'}</span><button class="too-btn" type="button" data-akcja="ponow">Spróbuj ponownie</button></div>`;
    } finally {
      kontener.setAttribute('aria-busy', 'false');
    }
  }
  korzen.addEventListener('click', (z) => { if ((z.target as HTMLElement).closest('[data-akcja=ponow]')) void wczytaj(); });
  void wczytaj();
  return () => { aktywny = false; };
}
