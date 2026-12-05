// Wczytanie i walidacja contracts/schemas/contract.json oraz zbudowanie modelu pomocniczego dla emiterów.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const PROSTE = new Set(['string', 'int', 'number', 'bool', 'timestamp', 'json']);

export function wczytajKontrakt(sciezka) {
  const tekst = readFileSync(sciezka, 'utf8');
  const kontrakt = JSON.parse(tekst);
  const hash = createHash('sha256').update(tekst).digest('hex').slice(0, 16);
  return { kontrakt, hash };
}

/** Rozbiera zapis typu pola: string | int | number | bool | timestamp | json | enum:X | type:X | array:<typ>. */
export function rozbierzTyp(zapis) {
  if (PROSTE.has(zapis)) return { rodzaj: 'prosty', nazwa: zapis };
  const [przedrostek, ...reszta] = zapis.split(':');
  const wartosc = reszta.join(':');
  if (przedrostek === 'enum' && wartosc) return { rodzaj: 'enum', nazwa: wartosc };
  if (przedrostek === 'type' && wartosc) return { rodzaj: 'typ', nazwa: wartosc };
  if (przedrostek === 'array' && wartosc) return { rodzaj: 'tablica', element: rozbierzTyp(wartosc) };
  throw new Error(`Nieznany zapis typu pola: ${zapis}`);
}

/** Sprawdza spójność kontraktu; zgłasza wyjątek z listą problemów. */
export function zweryfikujKontrakt(kontrakt) {
  const problemy = [];
  const nazwyEnum = new Set(kontrakt.enums.map((e) => e.name));
  const nazwyTypow = new Set(kontrakt.types.map((t) => t.name));
  const sprawdzTyp = (zapis, miejsce) => {
    try {
      const t = rozbierzTyp(zapis);
      const sprawdz = (x) => {
        if (x.rodzaj === 'enum' && !nazwyEnum.has(x.nazwa)) problemy.push(`${miejsce}: brak enum ${x.nazwa}`);
        if (x.rodzaj === 'typ' && !nazwyTypow.has(x.nazwa)) problemy.push(`${miejsce}: brak typu ${x.nazwa}`);
        if (x.rodzaj === 'tablica') sprawdz(x.element);
      };
      sprawdz(t);
    } catch (e) {
      problemy.push(`${miejsce}: ${e.message}`);
    }
  };
  for (const pole of kontrakt.envelope.fields) sprawdzTyp(pole.type, `Envelope.${pole.name}`);
  for (const typ of kontrakt.types) {
    for (const pole of typ.fields) sprawdzTyp(pole.type, `${typ.name}.${pole.name}`);
  }
  for (const zdarzenie of kontrakt.events) {
    if (!nazwyTypow.has(zdarzenie.payload)) problemy.push(`zdarzenie ${zdarzenie.type}: brak typu ${zdarzenie.payload}`);
    // Pola opcjonalne opisujące trasę HTTP: response (typ odpowiedzi) i route ("METODA /ścieżka").
    if (zdarzenie.response !== undefined && !nazwyTypow.has(zdarzenie.response)) {
      problemy.push(`zdarzenie ${zdarzenie.type}: brak typu odpowiedzi ${zdarzenie.response}`);
    }
    if (zdarzenie.route !== undefined && !/^(GET|POST|PUT|PATCH|DELETE) \/api\/\S*$/.test(zdarzenie.route)) {
      problemy.push(`zdarzenie ${zdarzenie.type}: zła trasa ${zdarzenie.route}`);
    }
  }
  const typyZdarzen = new Set();
  for (const zdarzenie of kontrakt.events) {
    if (typyZdarzen.has(zdarzenie.type)) problemy.push(`powtórzony typ zdarzenia ${zdarzenie.type}`);
    typyZdarzen.add(zdarzenie.type);
  }
  const kody = new Set();
  for (const blad of kontrakt.errors) {
    if (kody.has(blad.code)) problemy.push(`powtórzony kod błędu ${blad.code}`);
    kody.add(blad.code);
  }
  // Rejestr narzędzi (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): cel musi być wartością enumu ToolTarget, nazwy są unikalne, schemat argumentów to obiekt.
  const celeNarzedzi = new Set((kontrakt.enums.find((e) => e.name === 'ToolTarget')?.values ?? []).map((v) => v.value));
  const nazwyNarzedzi = new Set();
  for (const narzedzie of kontrakt.tools ?? []) {
    if (!narzedzie.name) problemy.push('narzędzie bez nazwy');
    else if (nazwyNarzedzi.has(narzedzie.name)) problemy.push(`powtórzona nazwa narzędzia ${narzedzie.name}`);
    nazwyNarzedzi.add(narzedzie.name);
    if (!celeNarzedzi.has(narzedzie.target)) problemy.push(`narzędzie ${narzedzie.name}: nieznany cel ${narzedzie.target}`);
    if (typeof narzedzie.argsSchema !== 'object' || narzedzie.argsSchema === null) {
      problemy.push(`narzędzie ${narzedzie.name}: argsSchema musi być obiektem JSON Schema`);
    }
  }
  if (problemy.length > 0) throw new Error(`Kontrakt niespójny:\n - ${problemy.join('\n - ')}`);
}

export function naSnake(nazwa) {
  return nazwa.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

export function naKamel(nazwa) {
  return nazwa.charAt(0).toLowerCase() + nazwa.slice(1);
}
