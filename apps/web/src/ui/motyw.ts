// Motyw jasny/ciemny: zapis w localStorage, domyślnie według systemu.
const KLUCZ = 'too-motyw';
export type Motyw = 'light' | 'dark';

export function wczytajMotyw(): Motyw {
  let zapisany: string | null = null;
  try {
    zapisany = localStorage.getItem(KLUCZ);
  } catch {
    /* magazyn niedostępny */
  }
  if (zapisany === 'light' || zapisany === 'dark') return zapisany;
  return 'dark';
}

export function ustawMotyw(motyw: Motyw): void {
  document.documentElement.setAttribute('data-theme', motyw);
  document.documentElement.classList.toggle('dark', motyw === 'dark');
  try {
    localStorage.setItem(KLUCZ, motyw);
  } catch {
    /* magazyn niedostępny */
  }
}

export function przelaczMotyw(): Motyw {
  const nowy: Motyw = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  ustawMotyw(nowy);
  return nowy;
}
