// Punkt wejścia klienta webowego Danaco Too.
import "./styles/tokeny-nexus.css";
import "./styles/wyglad.css";
import { AplikacjaToo } from './ui/app.ts';
import { zarejestrujKomponenty } from './ui/html.ts';
import { ustawMotyw, wczytajMotyw } from './ui/motyw.ts';

ustawMotyw(wczytajMotyw());
zarejestrujKomponenty();
const korzen = document.getElementById('aplikacja');
if (!korzen) throw new Error('Brak elementu #aplikacja');
const aplikacja = new AplikacjaToo();
void aplikacja.start(korzen);
