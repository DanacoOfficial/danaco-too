// Przybornik krawędzi: wąski pasek przy prawej krawędzi monitora z szybkimi działaniami.
import './styles.css';
import { el } from './lib/dom';
import { wywolaj } from './lib/most';

const AKCJE: { id: string; etykieta: string; opis: string; polecenie: string }[] = [
  { id: 'pomocnik', etykieta: 'Pomocnik', opis: 'Pomocnik przy kursorze z zaznaczonym tekstem', polecenie: 'otworz_pomocnika' },
  { id: 'okno', etykieta: 'Okno', opis: 'Otwórz okno główne', polecenie: 'otworz_okno_glowne' },
];

const korzen = document.getElementById('too-aplikacja')!;
const zamknij = el('button', { class: 'too-tytul__przycisk', type: 'button', 'aria-label': 'Schowaj przybornik' }, '×');
zamknij.addEventListener('click', () => void wywolaj('zamknij_okno_pomocnicze', { etykieta: 'przybornik' }));

korzen.replaceChildren(
  el(
    'div',
    { class: 'too-przybornik', 'data-testid': 'przybornik', 'data-tauri-drag-region': '' },
    zamknij,
    ...AKCJE.map((a) => {
      const b = el('button', { class: 'too-przybornik__akcja', type: 'button', title: a.opis, 'aria-label': a.opis, 'data-testid': `przybornik-${a.id}` }, a.etykieta);
      b.addEventListener('click', () => void wywolaj(a.polecenie));
      return b;
    }),
  ),
);
