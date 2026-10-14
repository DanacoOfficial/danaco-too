// Kontekst (makieta too-05): zdanie podsumowania w ramce Zorzy, kafle ze stanem tekstem, „Najbliżej”, agenci. API: GET /api/kontekst, /api/koszt, /api/zlecenia, /api/stan.
import type { ContextSnapshot, OrderInfo, UsageSummary } from '@danaco-too/contract';
import { BladRdzenia } from '../core/klient.ts';
import { esc, godzina, ikona, komunikatBledu, plakietka, stanSzkieletu, usd } from './html.ts';
import type { Aplikacja } from './typy.ts';

interface Termin { uid?: string; start: string; end?: string; summary: string; allDay?: boolean }
interface Nieprzeczytane { mail: number; phone: number; urgentMail: { id: number; account?: string; from?: string }[] }

export function terminy(kontekst: ContextSnapshot): Termin[] {
  const kal = (kontekst.calendar ?? {}) as { now?: Termin[]; next24h?: Termin[] };
  return [...(kal.now ?? []), ...(kal.next24h ?? [])];
}

export function nieprzeczytane(kontekst: ContextSnapshot): Nieprzeczytane {
  const n = (kontekst.unread ?? {}) as Partial<Nieprzeczytane>;
  return { mail: Number(n.mail ?? 0), phone: Number(n.phone ?? 0), urgentMail: Array.isArray(n.urgentMail) ? n.urgentMail : [] };
}

/** Jedno zdanie podsumowania stanu (bez danych z treści wiadomości). */
export function zdanieKontekstu(kontekst: ContextSnapshot, aktywniAgenci: number, wersja: string): string {
  const n = nieprzeczytane(kontekst);
  const czesci: string[] = [wersja ? `Rdzeń działa (wersja ${wersja}).` : 'Rdzeń działa.'];
  czesci.push(aktywniAgenci === 0 ? 'Żaden agent nie pracuje.' : aktywniAgenci === 1 ? 'Jeden agent pracuje.' : `Agentów w pracy: ${aktywniAgenci}.`);
  if (kontekst.openDecisions > 0) czesci.push(`Do podjęcia: ${kontekst.openDecisions} ${kontekst.openDecisions === 1 ? 'decyzja' : 'decyzji'}.`);
  if (kontekst.pendingApprovals > 0) czesci.push(`Do zatwierdzenia: ${kontekst.pendingApprovals} ${kontekst.pendingApprovals === 1 ? 'zadanie' : 'zadań'}.`);
  if (n.urgentMail.length > 0) czesci.push(`Pilnych wiadomości: ${n.urgentMail.length}.`);
  return czesci.join(' ');
}

function kafel(plak: string, wartosc: string, opis: string, dodatek = ''): string {
  return `<div class="too-kafel">${plak}<span class="too-kafel__wartosc">${esc(wartosc)}</span><span class="too-kafel__opis">${esc(opis)}</span>${dodatek}</div>`;
}

function terminHtml(t: Termin): string {
  const start = new Date(t.start);
  const teraz = Date.now();
  const roznica = Math.round((start.getTime() - teraz) / 60_000);
  const kiedy = roznica <= 0 ? 'trwa' : roznica < 60 ? `za ${roznica} min` : roznica < 1440 ? `za ${Math.round(roznica / 60)} h` : 'jutro';
  return `<div class="app-termin">${ikona('kalendarz', true)}<b class="too-num">${t.allDay ? 'cały dzień' : esc(godzina(t.start))}</b> ${esc(t.summary)}<span>${esc(kiedy)}</span></div>`;
}

export function montujKontekst(aplikacja: Aplikacja, korzen: HTMLElement): () => void {
  korzen.innerHTML = `
    <div class="too-ekran-glowa"><h2>Kontekst</h2><div class="too-ekran-glowa__koniec"><span id="plak-zywo"></span></div></div>
    <div class="app-tresc" id="zawartosc" aria-live="polite" aria-busy="true">${stanSzkieletu()}</div>`;
  const zawartosc = korzen.querySelector<HTMLElement>('#zawartosc')!;
  const plakZywo = korzen.querySelector<HTMLElement>('#plak-zywo')!;
  let aktywny = true;
  let kontekst: ContextSnapshot | null = null;
  let koszt: UsageSummary | null = null;
  let zlecenia: OrderInfo[] = [];
  let blad: string | null = null;

  function rysujZywo(): void {
    plakZywo.innerHTML = aplikacja.polaczenie === 'ok' ? plakietka('too', 'Na żywo') : plakietka('blad', 'Offline');
  }

  function rysuj(): void {
    if (!aktywny) return;
    rysujZywo();
    const ostrzezenie = blad
      ? `<div class="too-komunikat too-komunikat--blad" role="alert">${ikona('chmura-wyl')}<div><div class="too-komunikat__tytul">Rdzeń niedostępny</div><div class="too-komunikat__opis">${esc(blad)}${kontekst ? ' Pokazuję ostatni znany stan.' : ''}</div><button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-akcja="odswiez" style="margin-top:10px">Spróbuj teraz</button></div></div>`
      : '';
    if (!kontekst) { zawartosc.innerHTML = ostrzezenie || stanSzkieletu(); zawartosc.setAttribute('aria-busy', String(!blad)); return; }
    const m = aplikacja.migawka;
    const n = nieprzeczytane(kontekst);
    const pracujace = zlecenia.filter((z) => z.state === 'running');
    const agenci = m?.activeAgents ?? pracujace.length;
    const nadchodzace = terminy(kontekst);
    zawartosc.innerHTML = `${ostrzezenie}
      <div class="app-kontekst">
        <div class="app-stos">
          <div class="app-zdanie"><h3>${ikona('gwiazdka', true)}Co się dzieje w systemie</h3><p>${esc(zdanieKontekstu(kontekst, agenci, aplikacja.wersjaRdzenia))}</p>
            <div class="app-zdanie__stopka">Stan z ${esc(godzina(kontekst.generatedAt))} · odświeżanie co 30 s<button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="odswiez" style="margin-left:auto">Odśwież</button></div></div>
          <div class="too-kafle app-kafle too-sekwencja">
            ${kafel(kontekst.openDecisions > 0 ? plakietka('decyzja', 'Do podjęcia') : plakietka('ok', 'Brak'), String(kontekst.openDecisions), 'Decyzje')}
            ${kafel(kontekst.pendingApprovals > 0 ? plakietka('uwaga', 'Czeka') : plakietka('ok', 'Brak'), String(kontekst.pendingApprovals), 'Zatwierdzenia zadań')}
            ${kafel(agenci > 0 ? plakietka('too', 'Pracują') : plakietka('', 'Spokój'), String(agenci), 'Agenci w tle')}
            ${kafel(n.urgentMail.length > 0 ? plakietka('uwaga', `${n.urgentMail.length} pilnych`) : plakietka('', 'Poczta'), String(n.mail), 'Poczta nieprzeczytana')}
            ${kafel(plakietka('', 'Telefon'), String(n.phone), 'SMS i połączenia nieodebrane')}
            ${kafel(plakietka('akcent', 'Doba'), koszt ? usd(koszt.costUsd) : '–', `Koszt modelu · ${koszt?.calls ?? 0} odpowiedzi`)}
          </div>
          <div class="too-nadtytul">Najbliżej</div>
          ${nadchodzace.length === 0 ? '<div class="app-meta">Brak wydarzeń w ciągu najbliższych 24 godzin.</div>' : nadchodzace.map(terminHtml).join('')}
        </div>
        <div class="app-stos">
          <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:8px">Agenci</div>
            ${pracujace.length === 0 ? '<div class="too-lista__opis">Żaden agent nie pracuje.</div>' : `<div class="too-lista">${pracujace.map((z) => `<div class="too-lista__poz"><span class="too-ikona-tlo too-ikona-tlo--too" style="width:30px;height:30px">${ikona('agent', true)}</span><div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(z.title || z.id)}</div><div class="too-lista__opis">${esc(z.role || '')}</div></div>${typeof z.costUsd === 'number' ? `<b class="too-num" style="font-size:13px">${esc(usd(z.costUsd))}</b>` : ''}</div>`).join('')}</div>`}</div>
          <div class="too-karta app-karta-mala"><div class="too-nadtytul" style="margin-bottom:8px">Pilne wiadomości</div>
            ${n.urgentMail.length === 0 ? '<div class="too-lista__opis">Brak pilnych wiadomości.</div>' : `<div class="too-lista">${n.urgentMail.map((u) => `<div class="too-lista__poz">${ikona('wiadomosc', true)}<span class="too-lista__tytul app-ucinaj">${esc(u.from ?? 'Nadawca')}</span><div class="too-lista__koniec">${plakietka('uwaga', 'Pilne')}</div></div>`).join('')}</div>`}</div>
        </div>
      </div>`;
    zawartosc.setAttribute('aria-busy', 'false');
  }

  async function wczytaj(): Promise<void> {
    try {
      const [k, c, z] = await Promise.all([
        aplikacja.klient.kontekst(),
        aplikacja.klient.koszt(1).catch(() => null),
        aplikacja.klient.zlecenia().catch(() => ({ items: [] as OrderInfo[] })),
      ]);
      kontekst = k; koszt = c; zlecenia = z.items; blad = null;
    } catch (e) {
      blad = e instanceof BladRdzenia ? (e.offline ? 'Brak połączenia z rdzeniem.' : e.message) : 'Nie udało się pobrać kontekstu.';
    }
    rysuj();
  }

  korzen.addEventListener('click', (z) => { if ((z.target as HTMLElement).closest('[data-akcja=odswiez]')) void wczytaj(); });
  const wypiszKoperty = aplikacja.nasluchuj((k) => { if (['decisions.pending', 'queue.changed', 'notify.created', 'agents.state'].includes(k.type)) void wczytaj(); });
  const wypiszZmiany = aplikacja.naZmianie(() => { rysujZywo(); });
  const zegar = window.setInterval(() => void wczytaj(), 30_000);
  void wczytaj();
  return () => { aktywny = false; wypiszKoperty(); wypiszZmiany(); clearInterval(zegar); };
}
