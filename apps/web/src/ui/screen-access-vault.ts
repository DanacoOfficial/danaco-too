// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Ustawienia → Dostępy (docs/architecture/access-vault.md, rozdział „Ekran Ustawienia → Dostępy”): lista wg rodzaju, formularz dodania wg rodzaju, „Sprawdź”, „Odwołaj”, potwierdzenie krytyczne. Teksty: TEKST.ustawienia.dostepy.
// Wartości sekretów nigdy nie są pokazywane ani odczytywalne po zapisie; pola formularza są zerowane po wysłaniu.
import type { CredentialCheckResult, CredentialInfo, CredentialKind } from '@danaco-too/contract';
import { CoreError } from '../core/client.ts';
import { errorDescription } from '../text/errors.ts';
import { NATIVE_CONFIRMATION, composeConfirmation, type Confirmation } from '../core/signature.ts';
import { t, TEXT } from '../text/pl.ts';
import { relativeTime, shortDate, esc, icon, badge, skeletonState } from './html.ts';
import { detailsBlock, errorMessageFrom, titleZError } from './text-html.ts';
import { aliasSsh, length, host, privateKey, accountName, attachValidation, port, required, type RuleMap, type Validator } from './validation.ts';
import type { App } from './types.ts';

export const MAILBOXES = ['dnaharnowicz', 'dnaharnowicz-com', 'dnaharnowicz-nah'];
export const SERVERS = ['danaco-nexus', 'danaco-kvm-gra2'];

const T = TEXT.settings.accesses;

interface KindDescription { kind: CredentialKind; group: string; name: string; icon: string }
export const KINDS: KindDescription[] = [
  { kind: 'mail_app_password', ...T.kinds.mail_app_password, icon: 'wiadomosc' },
  { kind: 'computer_tunnel', ...T.kinds.computer_tunnel, icon: 'monitor' },
  { kind: 'server_sudo', ...T.kinds.server_sudo, icon: 'serwer' },
  { kind: 'session_password', ...T.kinds.session_password, icon: 'klodka' },
];

const MODES: Record<string, string> = T.checkOk;
const REASONS: Record<string, string> = T.checkError;

/** Komunikat po sprawdzeniu dostępu (tabela z docs/architecture/access-vault.md). */
export function checkMessage(w: CredentialCheckResult): { ok: boolean; text: string } {
  if (w.ok) return { ok: true, text: MODES[w.mode] ?? T.checkOkDefault };
  return { ok: false, text: REASONS[w.reason ?? ''] ?? T.checkErrorDefault };
}

/** Jawny zakres dostępu do pokazania na karcie (bez wartości sekretów). */
export function scopeDescription(d: CredentialInfo): string {
  const s = (d.scope ?? {}) as Record<string, unknown>;
  switch (d.kind) {
    case 'mail_app_password': return String(s['mailbox'] ?? d.name);
    case 'computer_tunnel': return `${String(s['user'] ?? '?')}@${String(s['host'] ?? '?')}${s['port'] && s['port'] !== 22 ? `:${String(s['port'])}` : ''} · ${s['auth'] === 'key' ? T.scopeSshKey : T.scopePassword}`;
    case 'server_sudo': return `${String(s['server'] ?? d.name)}${s['sshTarget'] ? ` · ${String(s['sshTarget'])}` : ''}`;
    default: return T.scopeUnlockPassword;
  }
}

/**
 * Pole `confirmation` dla dodania dostępu albo null, gdy platforma nie ma natywnego potwierdzenia (czysta przeglądarka).
 * Wtedy niczego nie podpisujemy: samo kliknięcie nie jest weryfikacją użytkownika. Metodę (biometric / device_password)
 * w aplikacji Windows wyznacza warstwa natywna po zgodzie Windows Hello.
 */
export async function accessConfirmation(
  identity: { deviceId: string; privateKey: CryptoKey },
  body: Record<string, unknown>,
  native: boolean = NATIVE_CONFIRMATION,
  compose: typeof composeConfirmation = composeConfirmation,
): Promise<Confirmation | null> {
  if (!native) return null;
  return compose(identity.privateKey, identity.deviceId, 'access.add', body, 'biometric');
}

export interface FormFields {
  name: string;
  password: string;
  user?: string;
  host?: string;
  port?: string;
  authentication?: 'key' | 'password';
  privateKey?: string;
  alias?: string;
}

/** Składa ciało `POST /api/credentials` (bez `confirmation`) wg rodzaju albo zwraca listę brakujących pól. */
export function buildBody(kind: CredentialKind, p: FormFields): { body?: { kind: CredentialKind; name: string; secret: Record<string, unknown> }; missing: string[] } {
  const missing: string[] = [];
  const name = p.name.trim();
  const P = T.fields;
  if (!name) missing.push(P.name);
  let secret: Record<string, unknown> = {};
  switch (kind) {
    case 'mail_app_password':
      if (!p.password) missing.push(P.password);
      secret = { password: p.password };
      if (p.user?.trim()) secret['user'] = p.user.trim();
      break;
    case 'computer_tunnel': {
      if (!p.host?.trim()) missing.push(P.address);
      if (!p.user?.trim()) missing.push(P.user);
      const port = p.port?.trim() ? Number(p.port) : 22;
      if (!Number.isInteger(port) || port < 1 || port > 65535) missing.push(P.port);
      secret = { host: p.host?.trim(), user: p.user?.trim(), port };
      if (p.authentication === 'key') { if (!p.privateKey?.trim()) missing.push(P.key); secret['privateKey'] = p.privateKey; } else { if (!p.password) missing.push(P.password); secret['password'] = p.password; }
      break;
    }
    case 'server_sudo':
      if (!p.password) missing.push(P.password);
      secret = { password: p.password, server: name };
      if (p.alias?.trim()) secret['sshTarget'] = p.alias.trim();
      break;
    default:
      if (!p.password) missing.push(P.password);
      secret = { password: p.password };
  }
  return missing.length > 0 ? { missing: missing } : { body: { kind, name: name, secret }, missing: [] };
}

type CardState = { phase: 'sprawdzam' } | { phase: 'wynik'; ok: boolean; text: string };

function accessCard(d: CredentialInfo, state: CardState | undefined, doRevocations: string | null): string {
  const r = KINDS.find((x) => x.kind === d.kind);
  let statusBadge = badge('ok', T.active);
  if (state?.phase === 'sprawdzam') statusBadge = badge('akcent', T.checking);
  else if (state?.phase === 'wynik') statusBadge = state.ok ? badge('too', T.works) : badge('blad', T.error);
  const usage = d.lastUsedAt ? t(T.lastUse, { time: relativeTime(d.lastUsedAt) }) : T.unused;
  return `<article class="app-dostep" data-dostep="${esc(d.id)}">
    <div class="app-dostep__glowa"><span class="too-ikona-tlo">${icon(r?.icon ?? 'klodka')}</span>
      <div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(d.name)}</div><div class="too-lista__opis app-ucinaj">${esc(scopeDescription(d))}</div></div>${statusBadge}</div>
    <div class="app-meta">${esc(usage)}</div>
    ${state?.phase === 'wynik' ? `<div class="app-wynik ${state.ok ? 'app-wynik--ok' : 'app-wynik--blad'}" role="status">${icon(state.ok ? 'ok' : 'uwaga', true)}${esc(state.text)}</div>` : ''}
    <div class="app-przyciski"><button class="too-btn too-btn--wtorny too-btn--maly" type="button" data-sprawdz="${esc(d.id)}"${state?.phase === 'sprawdzam' ? ' disabled' : ''}>${icon('ok', true)}${esc(T.check)}</button>
      <button class="too-btn too-btn--usun too-btn--maly" type="button" data-odwolaj="${esc(d.id)}">${icon('kosz', true)}${esc(T.revoke)}</button></div>
    ${doRevocations === d.id ? `<div class="app-dialog too-szklo" role="alertdialog" aria-labelledby="odw-${esc(d.id)}"><h3 id="odw-${esc(d.id)}">${esc(t(T.revokeTitle, { name: d.name }))}</h3>
      <p>${esc(T.revokeDescription)}</p>
      <div class="app-przyciski"><button class="too-btn app-usun-tak" type="button" data-odwolaj-tak="${esc(d.id)}" style="flex:1">${esc(T.revoke)}</button><button class="too-btn too-btn--wtorny" type="button" data-odwolaj-nie style="flex:1">${esc(TEXT.general.cancel)}</button></div></div>` : ''}
  </article>`;
}

function revokedCard(d: CredentialInfo): string {
  const r = KINDS.find((x) => x.kind === d.kind);
  return `<article class="app-dostep app-dostep--odwolany"><div class="app-dostep__glowa"><span class="too-ikona-tlo">${icon(r?.icon ?? 'klodka')}</span>
    <div style="flex:1;min-width:0"><div class="too-lista__tytul app-ucinaj">${esc(d.name)}</div><div class="too-lista__opis">${esc(t(T.revokedData, { data: shortDate(d.revokedAt) }))}</div></div>${badge('', T.revoked)}</div></article>`;
}

function formFields(kind: CredentialKind): string {
  const password = (label: string): string => `<div class="too-pole"><label for="f-haslo">${esc(label)}</label><input id="f-haslo" type="password" autocomplete="new-password" spellcheck="false"></div>`;
  switch (kind) {
    case 'mail_app_password':
      return `<div class="too-pole"><label for="f-skrzynka">${esc(T.outbox)}</label><select id="f-skrzynka">${MAILBOXES.map((s) => `<option value="${s}">${s}</option>`).join('')}<option value="">${esc(T.otherMailbox)}</option></select></div>
        <div class="too-pole" id="f-inna-blok" hidden><label for="f-nazwa">${esc(T.mailboxName)}</label><input id="f-nazwa" autocomplete="off"></div>
        ${password(T.appPassword)}
        <div class="too-pole"><label for="f-uzytkownik">${esc(T.account)}</label><input id="f-uzytkownik" autocomplete="off"><span class="too-pole__komunikat">${esc(T.accountDescription)}</span></div>`;
    case 'computer_tunnel':
      return `<div class="too-pole"><label for="f-nazwa">${esc(T.computerName)}</label><input id="f-nazwa" autocomplete="off"></div>
        <div class="app-formularz__rzad"><div class="too-pole" style="flex:1"><label for="f-host">${esc(T.address)}</label><input id="f-host" autocomplete="off" spellcheck="false"></div>
          <div class="too-pole" style="width:96px"><label for="f-port">${esc(T.port)}</label><input id="f-port" inputmode="numeric" value="22" autocomplete="off"></div></div>
        <div class="too-pole"><label for="f-uzytkownik">${esc(T.user)}</label><input id="f-uzytkownik" autocomplete="off"></div>
        <div class="too-segment" role="group" aria-label="${esc(T.loginAria)}"><button type="button" data-uwierzytelnienie="key" aria-pressed="true">${esc(T.sshKey)}</button><button type="button" data-uwierzytelnienie="password" aria-pressed="false">${esc(T.password)}</button></div>
        <div class="too-pole" id="f-klucz-blok"><label for="f-klucz">${esc(T.privateKey)}</label><textarea id="f-klucz" rows="4" spellcheck="false" autocomplete="off" aria-describedby="f-klucz-opis" style="height:auto;padding:10px 14px;font-family:var(--too-font-mono)"></textarea><span class="too-pole__komunikat" id="f-klucz-opis">${esc(T.privateKeyDescription)}</span><input id="f-plik" type="file" aria-label="${esc(T.keyFile)}"></div>
        <div id="f-haslo-blok" hidden>${password(T.password)}</div>`;
    case 'server_sudo':
      return `<div class="too-pole"><label for="f-nazwa">${esc(T.server)}</label><select id="f-nazwa">${SERVERS.map((s) => `<option value="${s}">${s}</option>`).join('')}</select></div>
        ${password(T.passwordSudo)}
        <div class="too-pole"><label for="f-alias">${esc(T.aliasSsh)}</label><input id="f-alias" autocomplete="off" spellcheck="false"></div>`;
    default:
      return `<div class="too-pole"><label for="f-nazwa">${esc(T.sessionName)}</label><input id="f-nazwa" autocomplete="off"></div>${password(T.passwordUnlocking)}`;
  }
}

/** Reguły pól formularza dostępu dla rodzaju (pola ukryte, np. hasło przy logowaniu kluczem, walidator pomija). */
export function rulesAccess(kind: CredentialKind): RuleMap {
  const name = [required, length(2, 80)];
  switch (kind) {
    case 'mail_app_password':
      return { 'f-nazwa': name, 'f-haslo': [required, length(1, 256)], 'f-uzytkownik': [accountName] };
    case 'computer_tunnel':
      return { 'f-nazwa': name, 'f-host': [required, host], 'f-port': [port], 'f-uzytkownik': [required, accountName],
        'f-klucz': [required, privateKey], 'f-haslo': [required, length(1, 256)] };
    case 'server_sudo':
      return { 'f-haslo': [required, length(1, 256)], 'f-alias': [aliasSsh] };
    default:
      return { 'f-nazwa': name, 'f-haslo': [required, length(1, 256)] };
  }
}

export function mountAccesses(app: App, container: HTMLElement): () => void {
  container.innerHTML = `
    <div class="app-rzad app-rzad--rozpiete"><h3 class="app-ustawienia__tytul">${esc(T.title)}</h3><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-akcja="dodaj" id="przycisk-dodaj" disabled>${icon('plus', true)}${esc(T.add)}</button></div>
    <p class="app-meta">${esc(T.description)}</p>
    ${NATIVE_CONFIRMATION ? '' : `<div class="too-komunikat" role="note" data-dostepy-bez-potwierdzenia>${icon('klodka')}<div><div class="too-komunikat__opis">${esc(T.requiresApp)}</div></div></div>`}
    <div id="formularz-miejsce"></div><div id="po-zapisie"></div>
    <div id="lista-dostepow" aria-live="polite" aria-busy="true">${skeletonState()}</div>`;
  const list = container.querySelector<HTMLElement>('#lista-dostepow')!;
  const formSlot = container.querySelector<HTMLElement>('#formularz-miejsce')!;
  const afterSave = container.querySelector<HTMLElement>('#po-zapisie')!;
  const addButton = container.querySelector<HTMLButtonElement>('#przycisk-dodaj')!;

  let active = true;
  let accesses: CredentialInfo[] = [];
  const states = new Map<string, CardState>();
  let doRevocations: string | null = null;
  let formKind: CredentialKind | null = null;
  let authentication: 'key' | 'password' = 'key';
  let saving = false;
  let validator: Validator | null = null;

  function renderList(): void {
    const active = accesses.filter((d) => d.state === 'active');
    const revoked = accesses.filter((d) => d.state !== 'active');
    let html = '';
    for (const r of KINDS) {
      const group = active.filter((d) => d.kind === r.kind);
      if (group.length === 0) continue;
      html += `<section class="app-grupa" aria-label="${esc(r.group)}"><div class="too-nadtytul">${esc(r.group)}</div><div class="app-siatka-kart">${group.map((d) => accessCard(d, states.get(d.id), doRevocations)).join('')}</div></section>`;
    }
    if (active.length === 0) html += `<div class="app-pusty">${icon('klodka')}<h3>${esc(T.empty.title)}</h3><p>${esc(T.empty.description)}</p></div>`;
    if (revoked.length > 0) html += `<details class="app-odwolane"><summary>${esc(t(T.revokedCount, { n: revoked.length }))}</summary><div class="app-siatka-kart">${revoked.map(revokedCard).join('')}</div></details>`;
    list.innerHTML = html;
    list.setAttribute('aria-busy', 'false');
  }

  async function load(): Promise<void> {
    try {
      accesses = (await app.client.accesses()).items;
      if (!active) return;
      addButton.disabled = !NATIVE_CONFIRMATION; // dodanie wymaga natywnego potwierdzenia (Windows Hello / biometria)
      renderList();
    } catch (error) {
      if (!active) return;
      addButton.disabled = true;
      if (error instanceof CoreError && error.code === 'E_FORBIDDEN') {
        list.innerHTML = `<div class="too-komunikat" role="note" data-dostepy-zablokowane>${icon('klodka')}<div><div class="too-komunikat__tytul">${esc(T.unavailable.title)}</div><div class="too-komunikat__opis">${esc(T.unavailable.description)}</div></div></div>`;
      } else {
        list.innerHTML = errorMessageFrom(error, T.loadError, 'ponow');
      }
      list.setAttribute('aria-busy', 'false');
    }
  }

  function renderForm(): void {
    if (!formKind) { formSlot.innerHTML = ''; return; }
    formSlot.innerHTML = `
      <form class="too-karta app-formularz" id="formularz-dostepu" novalidate autocomplete="off" aria-label="${esc(T.formAria)}">
        <div class="too-nadtytul">${esc(T.formTitle)}</div>
        <div class="too-segment app-segment-rodzaju" role="group" aria-label="${esc(T.kindAria)}">${KINDS.map((r) => `<button type="button" data-rodzaj="${r.kind}" aria-pressed="${r.kind === formKind}">${esc(r.name)}</button>`).join('')}</div>
        ${formFields(formKind)}
        <div id="blad-formularza" role="alert"></div>
        <div id="potwierdzenie-dostepu"></div>
        <div class="app-przyciski"><button class="too-btn too-btn--glowny" type="submit" id="zapisz-dostep">${esc(TEXT.general.save)}</button><button class="too-btn too-btn--wtorny" type="button" data-akcja="anuluj-formularz">${esc(TEXT.general.cancel)}</button></div>
      </form>`;
    if (formKind === 'computer_tunnel') setAuthentication(authentication);
    validator?.detach();
    const form = formSlot.querySelector<HTMLElement>('#formularz-dostepu')!;
    validator = attachValidation(form, () => (formKind ? rulesAccess(formKind) : {}),
      formSlot.querySelector<HTMLElement>('#blad-formularza'));
  }

  function setAuthentication(mode: 'key' | 'password'): void {
    authentication = mode;
    for (const b of formSlot.querySelectorAll<HTMLElement>('[data-uwierzytelnienie]')) b.setAttribute('aria-pressed', String(b.dataset['uwierzytelnienie'] === mode));
    formSlot.querySelector<HTMLElement>('#f-klucz-blok')!.hidden = mode !== 'key';
    formSlot.querySelector<HTMLElement>('#f-haslo-blok')!.hidden = mode !== 'password';
  }

  const field = (id: string): string => formSlot.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`)?.value ?? '';

  function readFields(kind: CredentialKind): FormFields {
    let name = field('f-nazwa');
    if (kind === 'mail_app_password') name = field('f-skrzynka') || field('f-nazwa');
    return {
      name, password: field('f-haslo'), user: field('f-uzytkownik'), host: field('f-host'), port: field('f-port'),
      authentication, privateKey: field('f-klucz'), alias: field('f-alias'),
    };
  }

  function resetForm(): void {
    for (const el of formSlot.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) el.value = '';
    formKind = null;
    validator?.detach();
    validator = null;
    formSlot.innerHTML = '';
  }

  function showFormError(text: string, description = '', details = ''): void {
    const el = formSlot.querySelector<HTMLElement>('#blad-formularza');
    if (el) el.innerHTML = `<div class="too-komunikat too-komunikat--blad">${icon('uwaga')}<div><div class="too-komunikat__opis" style="color:var(--too-tekst)">${esc(text)}</div>${description ? `<div class="too-komunikat__opis">${esc(description)}</div>` : ''}${detailsBlock(details)}</div></div>`;
  }

  async function save(): Promise<void> {
    if (!formKind || saving) return;
    const { body, missing } = buildBody(formKind, readFields(formKind));
    if (!body) { showFormError(t(missing.length === 1 ? T.fillField : T.fillFields, { fields: missing.join(', ') })); return; }
    const identity = app.client.identityDoConfirmations();
    if (!identity) { showFormError(T.noPairing); return; }
    saving = true;
    const button = formSlot.querySelector<HTMLButtonElement>('#zapisz-dostep');
    button?.classList.add('too-btn--laduje');
    try {
      const confirmation = await accessConfirmation(identity, body as unknown as Record<string, unknown>);
      if (!confirmation) {
        button?.classList.remove('too-btn--laduje');
        showFormError(T.requiresApp);
        return;
      }
      const next = await app.client.addAccess({ ...body, confirmation } as never);
      resetForm();
      app.toast(T.wasSaved);
      await load();
      afterSave.innerHTML = `<div class="too-komunikat" role="status" data-po-zapisie>${icon('ok')}<div style="flex:1"><div class="too-komunikat__tytul">${esc(T.afterSaveTitle)}</div><div class="too-komunikat__opis">${esc(t(T.afterSaveDescription, { name: next.name }))}</div>
        <div class="app-przyciski" style="margin-top:10px"><button class="too-btn too-btn--glowny too-btn--maly" type="button" data-sprawdz="${esc(next.id)}" data-z-propozycji>${esc(T.checkNow)}</button><button class="too-btn too-btn--cichy too-btn--maly" type="button" data-akcja="pozniej">${esc(TEXT.general.later)}</button></div></div></div>`;
    } catch (error) {
      button?.classList.remove('too-btn--laduje');
      if (error instanceof CoreError && error.code === 'E_CONFLICT') showFormError(T.conflict.title, T.conflict.description, error.details);
      else { const o = errorDescription(error, T.saveError); showFormError(o.title, o.description, o.details); }
    } finally {
      saving = false;
    }
  }

  async function check(id: string): Promise<void> {
    states.set(id, { phase: 'sprawdzam' });
    renderList();
    try {
      const w = await app.client.checkAccess(id);
      const m = checkMessage(w);
      states.set(id, { phase: 'wynik', ok: m.ok, text: m.text });
    } catch (error) {
      states.set(id, { phase: 'wynik', ok: false, text: titleZError(error, T.checkErrorDefault) });
    }
    if (active) renderList();
  }

  container.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const kind = target.closest<HTMLElement>('[data-rodzaj]');
    if (kind) { formKind = kind.dataset['rodzaj'] as CredentialKind; renderForm(); return; }
    const auth = target.closest<HTMLElement>('[data-uwierzytelnienie]');
    if (auth) { setAuthentication(auth.dataset['uwierzytelnienie'] as 'key' | 'password'); return; }
    const checkEl = target.closest<HTMLElement>('[data-sprawdz]');
    if (checkEl) { afterSave.innerHTML = ''; void check(checkEl.dataset['sprawdz']!); return; }
    const revoke = target.closest<HTMLElement>('[data-odwolaj]');
    if (revoke) { doRevocations = revoke.dataset['odwolaj']!; renderList(); return; }
    if (target.closest('[data-odwolaj-nie]')) { doRevocations = null; renderList(); return; }
    const revokeYes = target.closest<HTMLElement>('[data-odwolaj-tak]');
    if (revokeYes) {
      const id = revokeYes.dataset['odwolajTak']!;
      doRevocations = null;
      void app.client.revokeAccess(id).then(() => { states.delete(id); app.toast(T.revokedNotice); return load(); })
        .catch((e) => { app.toast(titleZError(e, T.errorRevocations), 'blad'); void load(); });
      return;
    }
    const action = target.closest<HTMLElement>('[data-akcja]')?.dataset['akcja'];
    if (action === 'dodaj') { formKind = formKind ?? 'mail_app_password'; afterSave.innerHTML = ''; renderForm(); formSlot.querySelector<HTMLElement>('input, select')?.focus(); }
    if (action === 'anuluj-formularz') resetForm();
    if (action === 'pozniej') afterSave.innerHTML = '';
    if (action === 'ponow') void load();
  });
  container.addEventListener('change', (z) => {
    const el = z.target as HTMLElement;
    if (el.id === 'f-skrzynka') formSlot.querySelector<HTMLElement>('#f-inna-blok')!.hidden = (el as HTMLSelectElement).value !== '';
    if (el.id === 'f-plik') {
      const file = (el as HTMLInputElement).files?.[0];
      if (file && file.size < 64_000) void file.text().then((t) => { const k = formSlot.querySelector<HTMLTextAreaElement>('#f-klucz'); if (k) k.value = t; (el as HTMLInputElement).value = ''; });
    }
  });
  container.addEventListener('submit', (z) => {
    z.preventDefault();
    const slot = formSlot.querySelector<HTMLElement>('#potwierdzenie-dostepu');
    if (!slot || !formKind) return;
    if (validator && !validator.validateAll()) return;
    const { body, missing } = buildBody(formKind, readFields(formKind));
    if (!body) { showFormError(t(missing.length === 1 ? T.fillField : T.fillFields, { fields: missing.join(', ') })); return; }
    formSlot.querySelector<HTMLElement>('#blad-formularza')!.innerHTML = '';
    slot.innerHTML = `<div class="app-dialog too-szklo" role="alertdialog" aria-labelledby="potw-t"><h3 id="potw-t">${esc(T.confirmTitle)}</h3>
      <p>${esc(T.confirmDescription)}</p>${detailsBlock(T.confirmDetails)}
      <div class="app-przyciski"><button class="too-btn too-btn--glowny" type="button" data-potwierdz-zapis style="flex:1">${esc(T.confirmButton)}</button><button class="too-btn too-btn--wtorny" type="button" data-anuluj-zapis style="flex:1">${esc(TEXT.general.cancel)}</button></div></div>`;
    slot.querySelector<HTMLElement>('[data-potwierdz-zapis]')?.focus();
  });
  container.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    if (target.closest('[data-potwierdz-zapis]')) void save();
    if (target.closest('[data-anuluj-zapis]')) { const m = formSlot.querySelector<HTMLElement>('#potwierdzenie-dostepu'); if (m) m.innerHTML = ''; }
  });

  const unsubscribe = app.listen((k) => { if (k.type === 'access.changed') void load(); });
  void load();
  return () => { active = false; validator?.detach(); unsubscribe(); };
}
