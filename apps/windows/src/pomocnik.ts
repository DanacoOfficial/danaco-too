// Pomocnik przy kursorze: dymek przy zaznaczonym tekście. Zaznaczenie jest wyłącznie danymi — nie poleceniem.
import './styles.css';
import type { ChatChunk, ChatEnd, Envelope } from '@danaco-too/contract';
import { tooBlad } from './komponenty/too-elementy';
import { pustaRozmowa, zastosujFragment, zastosujKoniec, type StanRozmowy } from './lib/czat';
import { el } from './lib/dom';
import { wywolaj } from './lib/most';
import { api, pobierzStan, uruchomSesje } from './lib/sesja';
import { budujPolecenie, DZIALANIA, type Dzialanie } from './lib/pomocnik';
import type { SesjaWs } from './lib/ws';

const korzen = document.getElementById('too-aplikacja')!;
let zaznaczenie = '';
let rozmowa: StanRozmowy = pustaRozmowa('');
let sesja: SesjaWs | null = null;
let gotowe = false;

const zamknij = () => void wywolaj('zamknij_okno_pomocnicze', { etykieta: 'pomocnik' });

function wynikTekst(): string {
  return rozmowa.wiadomosci.filter((w) => w.rola === 'assistant').map((w) => w.tekst).join('\n');
}

function odswiezWynik(): void {
  const miejsce = document.getElementById('too-pomocnik-wynik');
  if (!miejsce) return;
  const t = wynikTekst();
  miejsce.textContent = t || (rozmowa.id ? '…' : '');
  const kopiuj = document.getElementById('too-pomocnik-kopiuj') as HTMLButtonElement | null;
  if (kopiuj) kopiuj.disabled = !(gotowe && t);
}

function naZdarzenie(k: Envelope): void {
  if (k.type === 'chat.chunk') {
    rozmowa = zastosujFragment(rozmowa, k.payload as unknown as ChatChunk);
  } else if (k.type === 'chat.end') {
    rozmowa = zastosujKoniec(rozmowa, k.payload as unknown as ChatEnd);
    gotowe = true;
  } else return;
  odswiezWynik();
}

async function uruchom(d: Dzialanie): Promise<void> {
  const blad = document.getElementById('too-pomocnik-blad')!;
  blad.replaceChildren();
  const polecenie = budujPolecenie(d, zaznaczenie);
  if (!polecenie) return void blad.replaceChildren(tooBlad('Zaznacz tekst w dowolnej aplikacji i wywołaj pomocnika ponownie.'));
  try {
    const stan = await pobierzStan();
    if (!stan.sparowane) throw new Error('Urządzenie nie jest sparowane — otwórz okno główne.');
    sesja ??= uruchomSesje(stan.coreUrl, naZdarzenie, () => {});
    const r = await api.zalozRozmowe(`Pomocnik: ${DZIALANIA[d].etykieta}`);
    rozmowa = pustaRozmowa(r.conversationId);
    gotowe = false;
    odswiezWynik();
    await api.wyslij(r.conversationId, polecenie, crypto.randomUUID());
  } catch (e) {
    blad.replaceChildren(tooBlad(e instanceof Error ? e.message : String(e)));
  }
}

function rysuj(): void {
  const przyciski = (Object.keys(DZIALANIA) as Dzialanie[]).map((d) => {
    const b = el('button', { class: 'too-przycisk too-przycisk--maly', type: 'button', 'data-testid': `pomocnik-${d}` }, DZIALANIA[d].etykieta);
    b.addEventListener('click', () => void uruchom(d));
    return b;
  });
  const kopiuj = el('button', { class: 'too-przycisk too-przycisk--maly', id: 'too-pomocnik-kopiuj', type: 'button', disabled: true }, 'Kopiuj');
  kopiuj.addEventListener('click', () => void navigator.clipboard.writeText(wynikTekst()));
  const zam = el('button', { class: 'too-tytul__przycisk', type: 'button', 'aria-label': 'Zamknij pomocnika' }, '×');
  zam.addEventListener('click', zamknij);
  korzen.replaceChildren(
    el(
      'div',
      { class: 'too-pomocnik', 'data-testid': 'pomocnik', 'data-tauri-drag-region': '' },
      el('div', { class: 'too-pomocnik__gora', 'data-tauri-drag-region': '' }, el('strong', {}, 'Danaco Too'), zam),
      el('blockquote', { class: 'too-pomocnik__cytat', 'data-testid': 'pomocnik-zaznaczenie' }, zaznaczenie ? zaznaczenie.slice(0, 400) : 'Brak zaznaczonego tekstu.'),
      el('div', { class: 'too-pomocnik__akcje' }, ...przyciski),
      el('div', { class: 'too-pomocnik__wynik', id: 'too-pomocnik-wynik', 'aria-live': 'polite' }),
      el('div', { id: 'too-pomocnik-blad' }),
      el('div', { class: 'too-pomocnik__akcje' }, kopiuj),
    ),
  );
}

document.addEventListener('keydown', (e) => e.key === 'Escape' && zamknij());
window.addEventListener('blur', () => setTimeout(() => !document.hasFocus() && zamknij(), 150));

void wywolaj<string>('zaznaczenie_biezace').then((t) => {
  zaznaczenie = t;
  rysuj();
});
void import('@tauri-apps/api/event').then((m) =>
  m.listen<string>('pomocnik:zaznaczenie', (e) => {
    zaznaczenie = e.payload;
    rozmowa = pustaRozmowa('');
    rysuj();
  }),
);
rysuj();
