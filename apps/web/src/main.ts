// Punkt wejścia klienta webowego Danaco Too.
import './styles/too.css';
import './styles/zestaw.css';
import './styles/aplikacja.css';
import './styles/tekst.css';
import { AplikacjaToo } from './ui/app.ts';
import { zarejestrujKomponenty } from './ui/html.ts';
import { zastosujWyglad } from './ui/motyw.ts';

// Strony pobierania i instalacji (/pobierz/…) są statyczne; adres katalogu bez pliku trafia tu przez try_files serwera,
// więc przekierowujemy go na index.html tego katalogu, zanim wystartuje aplikacja.
if (/^\/pobierz(\/|$)/.test(location.pathname) && !location.pathname.endsWith('.html')) {
  location.replace(`${location.pathname.replace(/\/?$/, '/')}index.html${location.hash}`);
}
zastosujWyglad();
zarejestrujKomponenty();
const korzen = document.getElementById('aplikacja');
if (!korzen) throw new Error('Brak elementu #aplikacja');
const aplikacja = new AplikacjaToo();
void aplikacja.start(korzen);
