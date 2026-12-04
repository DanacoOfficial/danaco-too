// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Ustawienia → Dostępy (docs/architecture/credential-vault.md, rozdział „Ekran Ustawienia → Dostępy”): lista wg rodzaju, formularz dodania wg rodzaju, „Sprawdź”, „Odwołaj”, potwierdzenie krytyczne. Teksty: TEKST.ustawienia.dostepy.
// Wartości sekretów nigdy nie są pokazywane ani odczytywalne po zapisie; pola formularza są zerowane po wysłaniu.
import type { CredentialCheckResult, CredentialInfo, CredentialKind } from '@danaco-too/contract';
import { BladRdzenia } from '../core/client.ts';
import { opisBledu } from '../text/errors.ts';
import { POTWIERDZENIE_NATYWNE, zlozPotwierdzenie, type Potwierdzenie } from '../core/signature.ts';
import { t, TEKST } from '../text/pl.ts';
import { czasWzgledny, dataKrotka, esc, ikona, plakietka, stanSzkieletu } from './html.ts';
import { blokSzczegolow, komunikatZBledu, tytulZBledu } from './text-html.ts';
import { aliasSsh, dlugosc, host, kluczPrywatny, nazwaKonta, podlaczWalidacje, port, wymagane, type MapaRegul, type Walidator } from './validation.ts';
import type { Aplikacja } from './types.ts';

export const SKRZYNKI = ['dnaharnowicz', 'dnaharnowicz-com', 'dnaharnowicz-nah'];
export const SERWERY = ['danaco-nexus', 'danaco-kvm-gra2'];

const T = TEKST.ustawienia.dostepy;

interface OpisRodzaju { kind: CredentialKind; grupa: string; nazwa: string; ikona: string }
export const RODZAJE: OpisRodzaju[] = [
  { kind: 'mail_app_password', ...T.rodzaje.mail_app_password, ikona: 'wiadomosc' },
  { kind: 'computer_tunnel', ...T.rodzaje.computer_tunnel, ikona: 'monitor' },
  { kind: 'server_sudo', ...T.rodzaje.server_sudo, ikona: 'serwer' },
  { kind: 'session_password', ...T.rodzaje.session_password, ikona: 'klodka' },
];

const TRYBY: Record<string, string> = T.sprawdzenieOk;
const POWODY: Record<string, string> = T.sprawdzenieBlad;

/** Komunikat po sprawdzeniu dostępu (tabela z docs/architecture/credential-vault.md). */
export function komunikatSprawdzenia(w: CredentialCheckResult): { ok: boolean; tekst: string } {
  if (w.ok) return { ok: true, tekst: TRYBY[w.mode] ?? T.sprawdzenieOkDomyslne };
  return { ok: false, tekst: POWODY[w.reason ?? ''] ?? T.sprawdzenieBladDomyslny };
}

/** Jawny zakres dostępu do pokazania na karcie (bez wartości sekretów). */
export function opisZakresu(d: CredentialInfo): string {
  const s = (d.scope ?? {}) as Record<string, unknown>;
  switch (d.kind) {
    case 'mail_app_password': return String(s['mailbox'] ?? d.name);
    case 'computer_tunnel': return `${String(s['user'] ?? '?')}@${String(s['host'] ?? '?')}${s['port'] && s['port'] !== 22 ? `:${String(s['port'])}` : ''} · ${s['auth'] === 'key' ? T.zakresKluczSsh : T.zakresHaslo}`;
    case 'server_sudo': return `${String(s['server'] ?? d.name)}${s['sshTarget'] ? ` · ${String(s['sshTarget'])}` : ''}`;
    default: return T.zakresHasloOdblokowujace;
  }
}

/**
 * Pole `confirmation` dla dodania dostępu albo null, gdy platforma nie ma natywnego potwierdzenia (czysta przeglądarka).
 * Wtedy niczego nie podpisujemy: samo kliknięcie nie jest weryfikacją użytkownika. Metodę (biometric / device_password)
 * w aplikacji Windows wyznacza warstwa natywna po zgodzie Windows Hello.
 */
export async function potwierdzenieDostepu(
  tozsamosc: { deviceId: string; prywatny: CryptoKey },
  cialo: Record<string, unknown>,
  natywne: boolean = POTWIERDZENIE_NATYWNE,
  zloz: typeof zlozPotwierdzenie = zlozPotwierdzenie,
): Promise<Potwierdzenie | null> {
  if (!natywne) return null;
  return zloz(tozsamosc.prywatny, tozsamosc.deviceId, 'access.add', cialo, 'biometric');
}

export interface PolaFormularza {
  nazwa: string;
  haslo: string;
  uzytkownik?: string;
  host?: string;
  port?: string;
  uwierzytelnienie?: 'key' | 'password';
  kluczPrywatny?: string;
  alias?: string;
}

/** Składa ciało `POST /api/dostepy` (bez `confirmation`) wg rodzaju albo zwraca listę brakujących pól. */
export function zbudujCialo(kind: CredentialKind, p: PolaFormularza): { cialo?: { kind: CredentialKind; name: string; secret: Record<string, unknown> }; brakujace: string[] } {
  const brak: string[] = [];
  const nazwa = p.nazwa.trim();
  const P = T.pola;
  if (!nazwa) brak.push(P.nazwa);
  let secret: Record<string, unknown> = {};
  switch (kind) {
    case 'mail_app_password':
      if (!p.haslo) brak.push(P.haslo);
      secret = { password: p.haslo };
      if (p.uzytkownik?.trim()) secret['user'] = p.uzytkownik.trim();
      break;
    case 'computer_tunnel': {
      if (!p.host?.trim()) brak.push(P.adres);
      if (!p.uzytkownik?.trim()) brak.push(P.uzytkownik);
      const port = p.port?.trim() ? Number(p.port) : 22;
      if (!Number.isInteger(port) || port < 1 || port > 65535) brak.push(P.port);
      secret = { host: p.host?.trim(), user: p.uzytkownik?.trim(), port };
      if (p.uwierzytelnienie === 'key') { if (!p.kluczPrywatny?.trim()) brak.push(P.klucz); secret['privateKey'] = p.kluczPrywatny; } else { if (!p.haslo) brak.push(P.haslo); secret['password'] = p.haslo; }
      break;
    }
    case 'server_sudo':
      if (!p.haslo) brak.push(P.haslo);
      secret = { password: p.haslo, server: nazwa };
      if (p.alias?.trim()) secret['sshTarget'] = p.alias.trim();
      break;
    default:
      if (!p.haslo) brak.push(P.haslo);
      secret = { password: p.haslo };
  }
  return brak.length > 0 ? { brakujace: brak } : { cialo: { kind, name: nazwa, secret }, brakujace: [] };
}

type StanKarty = { faza: 'sprawdzam' } | { faza: 'wynik'; ok: boolean; tekst: string };

function kartaDostepu(d: CredentialInfo, stan: StanKarty | undefined, doOdwolania: string | null): string {
  const r = RODZAJE.find((x) => x.kind === d.kind);
  let plak = plakietka('ok', T.aktywny);
  if (stan?.faza === 'sprawdzam') plak = plakietka('akcent', T.sprawdzanie);
  else if (stan?.faza === 'wynik') plak = stan.ok ? plakietka('too', T.dziala) : plakietka('blad', T.blad);
  const uzycie = d.lastUsedAt ? t(T.ostatnieUzycie, { czas: czasWzgledny(d.lastUsedAt) }) : T.nieuzywany;
  return `<article class="app-dostep" data-dostep="${esc(d.id)}">
    <div class="app-dostep__glowa"><span class="too-ikona-tlo">${ikona(r?.ikona ?? 'klodka')}</span>
      <div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(d.name)}</div><div class="too-lista__opis app-ucinaj">${esc(opisZakresu(d))}</div></div>${plak}</div>
    <div class="app-meta">${esc(uzycie)}</div>
    ${stan?.faza === 'wynik' ? `<div class="app-wynik ${stan.ok ? 'app-wynik--ok' : 'app-wynik--blad'}" role="status">${ikona(stan.ok ? 'ok' : 'uwaga', true)}${esc(stan.tekst)}</div>` : ''}
    <div class="app-przyciski"><button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-sprawdz="${esc(d.id)}"${stan?.faza === 'sprawdzam' ? ' disabled' : ''}>${ikona('ok', true)}${esc(T.sprawdz)}</button>
      <button class="too-btn too-btn--usun too-btn--maly" type="button" data-odwolaj="${esc(d.id)}">${ikona('kosz', true)}${esc(T.odwolaj)}</button></div>
    ${doOdwolania === d.id ? `<div class="app-dialog too-szklo" role="alertdialog" aria-labelledby="odw-${esc(d.id)}"><h3 id="odw-${esc(d.id)}">${esc(t(T.odwolajTytul, { nazwa: d.name }))}</h3>
      <p>${esc(T.odwolajOpis)}</p>
      <div class="app-przyciski"><button class="too-btn app-usun-tak" type="button" data-odwolaj-tak="${esc(d.id)}" style="flex:1">${esc(T.odwolaj)}</button><button class="too-btn too-btn--wtorny" type="button" data-odwolaj-nie style="flex:1">${esc(TEKST.ogolne.anuluj)}</button></div></div>` : ''}
  </article>`;
}

function kartaOdwolana(d: CredentialInfo): string {
  const r = RODZAJE.find((x) => x.kind === d.kind);
  return `<article class="app-dostep app-dostep--odwolany"><div class="app-dostep__glowa"><span class="too-ikona-tlo">${ikona(r?.ikona ?? 'klodka')}</span>
    <div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(d.name)}</div><div class="too-lista__opis">${esc(t(T.odwolanyData, { data: dataKrotka(d.revokedAt) }))}</div></div>${plakietka('', T.odwolany)}</div></article>`;
}

function polaFormularza(kind: CredentialKind): string {
  const haslo = (etykieta: string): string => `<div class="too-pole"><label for="f-haslo">${esc(etykieta)}</label><input id="f-haslo" type="password" autocomplete="new-password" spellcheck="false"></div>`;
  switch (kind) {
    case 'mail_app_password':
      return `<div class="too-pole"><label for="f-skrzynka">${esc(T.skrzynka)}</label><select id="f-skrzynka">${SKRZYNKI.map((s) => `<option value="${s}">${s}</option>`).join('')}<option value="">${esc(T.innaSkrzynka)}</option></select></div>
        <div class="too-pole" id="f-inna-blok" hidden><label for="f-nazwa">${esc(T.nazwaSkrzynki)}</label><input id="f-nazwa" autocomplete="off"></div>
        ${haslo(T.hasloAplikacji)}
        <div class="too-pole"><label for="f-uzytkownik">${esc(T.konto)}</label><input id="f-uzytkownik" autocomplete="off"><span class="too-pole__komunikat">${esc(T.kontoOpis)}</span></div>`;
    case 'computer_tunnel':
      return `<div class="too-pole"><label for="f-nazwa">${esc(T.nazwaKomputera)}</label><input id="f-nazwa" autocomplete="off"></div>
        <div class="app-formularz__rzad"><div class="too-pole" style="flex:1"><label for="f-host">${esc(T.adres)}</label><input id="f-host" autocomplete="off" spellcheck="false"></div>
          <div class="too-pole" style="width:96px"><label for="f-port">${esc(T.port)}</label><input id="f-port" inputmode="numeric" value="22" autocomplete="off"></div></div>
        <div class="too-pole"><label for="f-uzytkownik">${esc(T.uzytkownik)}</label><input id="f-uzytkownik" autocomplete="off"></div>
        <div class="too-segment" role="group" aria-label="${esc(T.logowanieAria)}"><button type="button" data-uwierzytelnienie="key" aria-pressed="true">${esc(T.kluczSsh)}</button><button type="button" data-uwierzytelnienie="password" aria-pressed="false">${esc(T.haslo)}</button></div>
        <div class="too-pole" id="f-klucz-blok"><label for="f-klucz">${esc(T.kluczPrywatny)}</label><textarea id="f-klucz" rows="4" spellcheck="false" autocomplete="off" aria-describedby="f-klucz-opis" style="height:auto;padding:10px 14px;font-family:var(--too-font-mono)"></textarea><span class="too-pole__komunikat" id="f-klucz-opis">${esc(T.kluczPrywatnyOpis)}</span><input id="f-plik" type="file" aria-label="${esc(T.plikKlucza)}"></div>
        <div id="f-haslo-blok" hidden>${haslo(T.haslo)}</div>`;
    case 'server_sudo':
      return `<div class="too-pole"><label for="f-nazwa">${esc(T.serwer)}</label><select id="f-nazwa">${SERWERY.map((s) => `<option value="${s}">${s}</option>`).join('')}</select></div>
        ${haslo(T.hasloSudo)}
        <div class="too-pole"><label for="f-alias">${esc(T.aliasSsh)}</label><input id="f-alias" autocomplete="off" spellcheck="false"></div>`;
    default:
      return `<div class="too-pole"><label for="f-nazwa">${esc(T.nazwaSesji)}</label><input id="f-nazwa" autocomplete="off"></div>${haslo(T.hasloOdblokowujace)}`;
  }
}

/** Reguły pól formularza dostępu dla rodzaju (pola ukryte, np. hasło przy logowaniu kluczem, walidator pomija). */
export function regulyDostepu(kind: CredentialKind): MapaRegul {
  const nazwa = [wymagane, dlugosc(2, 80)];
  switch (kind) {
    case 'mail_app_password':
      return { 'f-nazwa': nazwa, 'f-haslo': [wymagane, dlugosc(1, 256)], 'f-uzytkownik': [nazwaKonta] };
    case 'computer_tunnel':
      return { 'f-nazwa': nazwa, 'f-host': [wymagane, host], 'f-port': [port], 'f-uzytkownik': [wymagane, nazwaKonta],
        'f-klucz': [wymagane, kluczPrywatny], 'f-haslo': [wymagane, dlugosc(1, 256)] };
    case 'server_sudo':
      return { 'f-haslo': [wymagane, dlugosc(1, 256)], 'f-alias': [aliasSsh] };
    default:
      return { 'f-nazwa': nazwa, 'f-haslo': [wymagane, dlugosc(1, 256)] };
  }
}

export function montujDostepy(aplikacja: Aplikacja, kontener: HTMLElement): () => void {
  kontener.innerHTML = `
    <div class="app-rzad app-rzad--rozpiete"><h3 class="app-ustawienia__tytul">${esc(T.tytul)}</h3><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="dodaj" id="przycisk-dodaj" disabled>${ikona('plus', true)}${esc(T.dodaj)}</button></div>
    <p class="app-meta">${esc(T.opis)}</p>
    ${POTWIERDZENIE_NATYWNE ? '' : `<div class="too-komunikat" role="note" data-dostepy-bez-potwierdzenia>${ikona('klodka')}<div><div class="too-komunikat__opis">${esc(T.wymagaAplikacji)}</div></div></div>`}
    <div id="formularz-miejsce"></div><div id="po-zapisie"></div>
    <div id="lista-dostepow" aria-live="polite" aria-busy="true">${stanSzkieletu()}</div>`;
  const lista = kontener.querySelector<HTMLElement>('#lista-dostepow')!;
  const miejsceFormularza = kontener.querySelector<HTMLElement>('#formularz-miejsce')!;
  const poZapisie = kontener.querySelector<HTMLElement>('#po-zapisie')!;
  const przyciskDodaj = kontener.querySelector<HTMLButtonElement>('#przycisk-dodaj')!;

  let aktywny = true;
  let dostepy: CredentialInfo[] = [];
  const stany = new Map<string, StanKarty>();
  let doOdwolania: string | null = null;
  let rodzajFormularza: CredentialKind | null = null;
  let uwierzytelnienie: 'key' | 'password' = 'key';
  let zapisuje = false;
  let walidator: Walidator | null = null;

  function rysujListe(): void {
    const aktywne = dostepy.filter((d) => d.state === 'active');
    const odwolane = dostepy.filter((d) => d.state !== 'active');
    let html = '';
    for (const r of RODZAJE) {
      const grupa = aktywne.filter((d) => d.kind === r.kind);
      if (grupa.length === 0) continue;
      html += `<section class="app-grupa" aria-label="${esc(r.grupa)}"><div class="too-nadtytul">${esc(r.grupa)}</div><div class="app-siatka-kart">${grupa.map((d) => kartaDostepu(d, stany.get(d.id), doOdwolania)).join('')}</div></section>`;
    }
    if (aktywne.length === 0) html += `<div class="app-pusty">${ikona('klodka')}<h3>${esc(T.pusty.tytul)}</h3><p>${esc(T.pusty.opis)}</p></div>`;
    if (odwolane.length > 0) html += `<details class="app-odwolane"><summary>${esc(t(T.odwolane, { n: odwolane.length }))}</summary><div class="app-siatka-kart">${odwolane.map(kartaOdwolana).join('')}</div></details>`;
    lista.innerHTML = html;
    lista.setAttribute('aria-busy', 'false');
  }

  async function wczytaj(): Promise<void> {
    try {
      dostepy = (await aplikacja.klient.dostepy()).items;
      if (!aktywny) return;
      przyciskDodaj.disabled = !POTWIERDZENIE_NATYWNE; // dodanie wymaga natywnego potwierdzenia (Windows Hello / biometria)
      rysujListe();
    } catch (blad) {
      if (!aktywny) return;
      przyciskDodaj.disabled = true;
      if (blad instanceof BladRdzenia && blad.kod === 'E_FORBIDDEN') {
        lista.innerHTML = `<div class="too-komunikat" role="note" data-dostepy-zablokowane>${ikona('klodka')}<div><div class="too-komunikat__tytul">${esc(T.niedostepne.tytul)}</div><div class="too-komunikat__opis">${esc(T.niedostepne.opis)}</div></div></div>`;
      } else {
        lista.innerHTML = komunikatZBledu(blad, T.bladWczytania, 'ponow');
      }
      lista.setAttribute('aria-busy', 'false');
    }
  }

  function rysujFormularz(): void {
    if (!rodzajFormularza) { miejsceFormularza.innerHTML = ''; return; }
    miejsceFormularza.innerHTML = `
      <form class="too-karta app-formularz" id="formularz-dostepu" novalidate autocomplete="off" aria-label="${esc(T.formularzAria)}">
        <div class="too-nadtytul">${esc(T.formularzTytul)}</div>
        <div class="too-segment app-segment-rodzaju" role="group" aria-label="${esc(T.rodzajAria)}">${RODZAJE.map((r) => `<button type="button" data-rodzaj="${r.kind}" aria-pressed="${r.kind === rodzajFormularza}">${esc(r.nazwa)}</button>`).join('')}</div>
        ${polaFormularza(rodzajFormularza)}
        <div id="blad-formularza" role="alert"></div>
        <div id="potwierdzenie-dostepu"></div>
        <div class="app-przyciski"><button class="too-btn too-btn--glowny" type="submit" id="zapisz-dostep">${esc(TEKST.ogolne.zapisz)}</button><button class="too-btn too-btn--wtorny" type="button" data-akcja="anuluj-formularz">${esc(TEKST.ogolne.anuluj)}</button></div>
      </form>`;
    if (rodzajFormularza === 'computer_tunnel') ustawUwierzytelnienie(uwierzytelnienie);
    walidator?.odlacz();
    const formularz = miejsceFormularza.querySelector<HTMLElement>('#formularz-dostepu')!;
    walidator = podlaczWalidacje(formularz, () => (rodzajFormularza ? regulyDostepu(rodzajFormularza) : {}),
      miejsceFormularza.querySelector<HTMLElement>('#blad-formularza'));
  }

  function ustawUwierzytelnienie(tryb: 'key' | 'password'): void {
    uwierzytelnienie = tryb;
    for (const b of miejsceFormularza.querySelectorAll<HTMLElement>('[data-uwierzytelnienie]')) b.setAttribute('aria-pressed', String(b.dataset['uwierzytelnienie'] === tryb));
    miejsceFormularza.querySelector<HTMLElement>('#f-klucz-blok')!.hidden = tryb !== 'key';
    miejsceFormularza.querySelector<HTMLElement>('#f-haslo-blok')!.hidden = tryb !== 'password';
  }

  const pole = (id: string): string => miejsceFormularza.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`)?.value ?? '';

  function odczytajPola(kind: CredentialKind): PolaFormularza {
    let nazwa = pole('f-nazwa');
    if (kind === 'mail_app_password') nazwa = pole('f-skrzynka') || pole('f-nazwa');
    return {
      nazwa, haslo: pole('f-haslo'), uzytkownik: pole('f-uzytkownik'), host: pole('f-host'), port: pole('f-port'),
      uwierzytelnienie, kluczPrywatny: pole('f-klucz'), alias: pole('f-alias'),
    };
  }

  function wyzerujFormularz(): void {
    for (const el of miejsceFormularza.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) el.value = '';
    rodzajFormularza = null;
    walidator?.odlacz();
    walidator = null;
    miejsceFormularza.innerHTML = '';
  }

  function pokazBladFormularza(tekst: string, opis = '', szczegoly = ''): void {
    const el = miejsceFormularza.querySelector<HTMLElement>('#blad-formularza');
    if (el) el.innerHTML = `<div class="too-komunikat too-komunikat--blad">${ikona('uwaga')}<div><div class="too-komunikat__opis" style="color:var(--too-tekst)">${esc(tekst)}</div>${opis ? `<div class="too-komunikat__opis">${esc(opis)}</div>` : ''}${blokSzczegolow(szczegoly)}</div></div>`;
  }

  async function zapisz(): Promise<void> {
    if (!rodzajFormularza || zapisuje) return;
    const { cialo, brakujace } = zbudujCialo(rodzajFormularza, odczytajPola(rodzajFormularza));
    if (!cialo) { pokazBladFormularza(t(brakujace.length === 1 ? T.uzupelnijPole : T.uzupelnijPola, { pola: brakujace.join(', ') })); return; }
    const tozsamosc = aplikacja.klient.tozsamoscDoPotwierdzen();
    if (!tozsamosc) { pokazBladFormularza(T.brakParowania); return; }
    zapisuje = true;
    const przycisk = miejsceFormularza.querySelector<HTMLButtonElement>('#zapisz-dostep');
    przycisk?.classList.add('too-btn--laduje');
    try {
      const confirmation = await potwierdzenieDostepu(tozsamosc, cialo as unknown as Record<string, unknown>);
      if (!confirmation) {
        przycisk?.classList.remove('too-btn--laduje');
        pokazBladFormularza(T.wymagaAplikacji);
        return;
      }
      const nowy = await aplikacja.klient.dodajDostep({ ...cialo, confirmation } as never);
      wyzerujFormularz();
      aplikacja.toast(T.zapisano);
      await wczytaj();
      poZapisie.innerHTML = `<div class="too-komunikat" role="status" data-po-zapisie>${ikona('ok')}<div style="flex:1"><div class="too-komunikat__tytul">${esc(T.poZapisieTytul)}</div><div class="too-komunikat__opis">${esc(t(T.poZapisieOpis, { nazwa: nowy.name }))}</div>
        <div class="app-przyciski" style="margin-top:10px"><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-sprawdz="${esc(nowy.id)}" data-z-propozycji>${esc(T.sprawdzTeraz)}</button><button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="pozniej">${esc(TEKST.ogolne.pozniej)}</button></div></div></div>`;
    } catch (blad) {
      przycisk?.classList.remove('too-btn--laduje');
      if (blad instanceof BladRdzenia && blad.kod === 'E_CONFLICT') pokazBladFormularza(T.konflikt.tytul, T.konflikt.opis, blad.szczegoly);
      else { const o = opisBledu(blad, T.bladZapisu); pokazBladFormularza(o.tytul, o.opis, o.szczegoly); }
    } finally {
      zapisuje = false;
    }
  }

  async function sprawdz(id: string): Promise<void> {
    stany.set(id, { faza: 'sprawdzam' });
    rysujListe();
    try {
      const w = await aplikacja.klient.sprawdzDostep(id);
      const m = komunikatSprawdzenia(w);
      stany.set(id, { faza: 'wynik', ok: m.ok, tekst: m.tekst });
    } catch (blad) {
      stany.set(id, { faza: 'wynik', ok: false, tekst: tytulZBledu(blad, T.sprawdzenieBladDomyslny) });
    }
    if (aktywny) rysujListe();
  }

  kontener.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    const rodzaj = cel.closest<HTMLElement>('[data-rodzaj]');
    if (rodzaj) { rodzajFormularza = rodzaj.dataset['rodzaj'] as CredentialKind; rysujFormularz(); return; }
    const uw = cel.closest<HTMLElement>('[data-uwierzytelnienie]');
    if (uw) { ustawUwierzytelnienie(uw.dataset['uwierzytelnienie'] as 'key' | 'password'); return; }
    const sprawdzEl = cel.closest<HTMLElement>('[data-sprawdz]');
    if (sprawdzEl) { poZapisie.innerHTML = ''; void sprawdz(sprawdzEl.dataset['sprawdz']!); return; }
    const odwolaj = cel.closest<HTMLElement>('[data-odwolaj]');
    if (odwolaj) { doOdwolania = odwolaj.dataset['odwolaj']!; rysujListe(); return; }
    if (cel.closest('[data-odwolaj-nie]')) { doOdwolania = null; rysujListe(); return; }
    const odwolajTak = cel.closest<HTMLElement>('[data-odwolaj-tak]');
    if (odwolajTak) {
      const id = odwolajTak.dataset['odwolajTak']!;
      doOdwolania = null;
      void aplikacja.klient.odwolajDostep(id).then(() => { stany.delete(id); aplikacja.toast(T.odwolano); return wczytaj(); })
        .catch((e) => { aplikacja.toast(tytulZBledu(e, T.bladOdwolania), 'blad'); void wczytaj(); });
      return;
    }
    const akcja = cel.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    if (akcja === 'dodaj') { rodzajFormularza = rodzajFormularza ?? 'mail_app_password'; poZapisie.innerHTML = ''; rysujFormularz(); miejsceFormularza.querySelector<HTMLElement>('input, select')?.focus(); }
    if (akcja === 'anuluj-formularz') wyzerujFormularz();
    if (akcja === 'pozniej') poZapisie.innerHTML = '';
    if (akcja === 'ponow') void wczytaj();
  });
  kontener.addEventListener('change', (z) => {
    const el = z.target as HTMLElement;
    if (el.id === 'f-skrzynka') miejsceFormularza.querySelector<HTMLElement>('#f-inna-blok')!.hidden = (el as HTMLSelectElement).value !== '';
    if (el.id === 'f-plik') {
      const plik = (el as HTMLInputElement).files?.[0];
      if (plik && plik.size < 64_000) void plik.text().then((t) => { const k = miejsceFormularza.querySelector<HTMLTextAreaElement>('#f-klucz'); if (k) k.value = t; (el as HTMLInputElement).value = ''; });
    }
  });
  kontener.addEventListener('submit', (z) => {
    z.preventDefault();
    const miejsce = miejsceFormularza.querySelector<HTMLElement>('#potwierdzenie-dostepu');
    if (!miejsce || !rodzajFormularza) return;
    if (walidator && !walidator.sprawdzWszystko()) return;
    const { cialo, brakujace } = zbudujCialo(rodzajFormularza, odczytajPola(rodzajFormularza));
    if (!cialo) { pokazBladFormularza(t(brakujace.length === 1 ? T.uzupelnijPole : T.uzupelnijPola, { pola: brakujace.join(', ') })); return; }
    miejsceFormularza.querySelector<HTMLElement>('#blad-formularza')!.innerHTML = '';
    miejsce.innerHTML = `<div class="app-dialog too-szklo" role="alertdialog" aria-labelledby="potw-t"><h3 id="potw-t">${esc(T.potwierdzTytul)}</h3>
      <p>${esc(T.potwierdzOpis)}</p>${blokSzczegolow(T.potwierdzSzczegoly)}
      <div class="app-przyciski"><button class="too-btn too-btn--glowny" type="button" data-potwierdz-zapis style="flex:1">${esc(T.potwierdzPrzycisk)}</button><button class="too-btn too-btn--wtorny" type="button" data-anuluj-zapis style="flex:1">${esc(TEKST.ogolne.anuluj)}</button></div></div>`;
    miejsce.querySelector<HTMLElement>('[data-potwierdz-zapis]')?.focus();
  });
  kontener.addEventListener('click', (z) => {
    const cel = z.target as HTMLElement;
    if (cel.closest('[data-potwierdz-zapis]')) void zapisz();
    if (cel.closest('[data-anuluj-zapis]')) { const m = miejsceFormularza.querySelector<HTMLElement>('#potwierdzenie-dostepu'); if (m) m.innerHTML = ''; }
  });

  const wypisz = aplikacja.nasluchuj((k) => { if (k.type === 'access.changed') void wczytaj(); });
  void wczytaj();
  return () => { aktywny = false; walidator?.odlacz(); wypisz(); };
}
