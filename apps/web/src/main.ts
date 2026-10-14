// Punkt wejścia klienta webowego Danaco Too.
import './styles/too.css';
import './styles/zestaw.css';
import './styles/aplikacja.css';
import './styles/tekst.css';
import { AplikacjaToo } from './ui/app.ts';
import { zarejestrujKomponenty } from './ui/html.ts';
import { zastosujWyglad } from './ui/motyw.ts';

zastosujWyglad();
zarejestrujKomponenty();
const korzen = document.getElementById('aplikacja');
if (!korzen) throw new Error('Brak elementu #aplikacja');
const aplikacja = new AplikacjaToo();
void aplikacja.start(korzen);
