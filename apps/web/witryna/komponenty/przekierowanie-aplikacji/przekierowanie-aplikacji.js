// Komponent przekierowanie-aplikacji: aplikacja web przeniosła się z / pod /app/. Stare zakładki i skróty w postaci
// https://too.danaco-group.pl/#<ekran> (trasy aplikacji w części po #) trafiają do /app/#<ekran>. Kotwice sekcji
// witryny (#funkcje, #platformy, …) zostają na stronie.
const KOTWICE_WITRYNY = new Set(['', '#', '#start', '#funkcje', '#platformy', '#bezpieczenstwo', '#pytania', '#kontakt', '#tresc']);
export function zamontuj() {
  const hash = location.hash;
  if (location.pathname === '/' && !KOTWICE_WITRYNY.has(hash) && /^#\/?[a-z]/.test(hash)) {
    location.replace('/app/' + hash);
  }
}
zamontuj();
