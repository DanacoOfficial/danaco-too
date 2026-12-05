// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/screen-credential-store.ts
// Responsibility:   Implements screen-credential-store.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Ustawienia > Dostępy (docs/architecture/credential-store.md, rozdział „Ekran Ustawienia > Dostępy”): lista według rodzaju, formularz dodania według rodzaju, „Sprawdź”, „Odwołaj”, potwierdzenie krytyczne. Teksty: TEKST.ustawienia.dostepy.
// Wartości sekretów nigdy nie są pokazywane ani odczytywalne po zapisie; pola formularza są zerowane po wysłaniu.
import type { CredentialCheckResult, CredentialInfo, CredentialKind } from '@danaco-too/contract';
import { CoreError } from '../core/client.ts';
import { errorDescription } from '../text/errors.ts';
import { NATIVE_CONFIRMATION, composeConfirmation, type Confirmation } from '../core/signature.ts';
import { t, TEXT } from '../text/pl.ts';
import { relativeTime, shortDate, escapeHtml, icon, badge, skeletonState } from './html.ts';
import { detailsBlock, errorMessageFrom, titleFromError } from './text-html.ts';
import { aliasSsh, length, host, privateKey, accountName, attachValidation, port, required, type RuleMap, type Validator } from './validation.ts';
import type { App } from './types.ts';

export const MAILBOXES = ['dnaharnowicz', 'dnaharnowicz-com', 'dnaharnowicz-nah'];
export const SERVERS = ['danaco-nexus', 'danaco-kvm-gra2'];

const T = TEXT.settings.accesses;

interface KindDescription { kind: CredentialKind; group: string; name: string; icon: string }
export const KINDS: KindDescription[] = [
  { kind: 'mail_app_password', ...T.kinds.mail_app_password, icon: 'message' },
  { kind: 'computer_tunnel', ...T.kinds.computer_tunnel, icon: 'monitor' },
  { kind: 'server_sudo', ...T.kinds.server_sudo, icon: 'server' },
  { kind: 'session_password', ...T.kinds.session_password, icon: 'padlock' },
];

const MODES: Record<string, string> = T.checkOk;
const REASONS: Record<string, string> = T.checkError;

/** Funkcja zwraca komunikat po sprawdzeniu dostępu (tabela z docs/architecture/credential-store.md). */
export function checkMessage(w: CredentialCheckResult): { ok: boolean; text: string } {
  if (w.ok) return { ok: true, text: MODES[w.mode] ?? T.checkOkDefault };
  return { ok: false, text: REASONS[w.reason ?? ''] ?? T.checkErrorDefault };
}

/** Funkcja zwraca jawny zakres dostępu do pokazania na karcie (bez wartości sekretów). */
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

/** Składa ciało `POST /api/credentials` (bez `confirmation`) według rodzaju albo zwraca listę brakujących pól. */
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

type CardState = { phase: 'checking' } | { phase: 'result'; ok: boolean; text: string };

function accessCard(d: CredentialInfo, state: CardState | undefined, idToRevoke: string | null): string {
  const r = KINDS.find((x) => x.kind === d.kind);
  let statusBadge = badge('ok', T.active);
  if (state?.phase === 'checking') statusBadge = badge('accent', T.checking);
  else if (state?.phase === 'result') statusBadge = state.ok ? badge('too', T.works) : badge('error', T.error);
  const usage = d.lastUsedAt ? t(T.lastUse, { time: relativeTime(d.lastUsedAt) }) : T.unused;
  return `<article class="app-access" data-access="${escapeHtml(d.id)}">
    <div class="app-access__head"><span class="too-icon-background">${icon(r?.icon ?? 'padlock')}</span>
      <div style="flex:1;min-width:0"><div class="too-list__title app-truncate">${escapeHtml(d.name)}</div><div class="too-list__description app-truncate">${escapeHtml(scopeDescription(d))}</div></div>${statusBadge}</div>
    <div class="app-meta">${escapeHtml(usage)}</div>
    ${state?.phase === 'result' ? `<div class="app-result ${state.ok ? 'app-result--ok' : 'app-result--error'}" role="status">${icon(state.ok ? 'ok' : 'warning', true)}${escapeHtml(state.text)}</div>` : ''}
    <div class="app-buttons"><button class="too-btn too-btn--secondary too-btn--small" type="button" data-check="${escapeHtml(d.id)}"${state?.phase === 'checking' ? ' disabled' : ''}>${icon('ok', true)}${escapeHtml(T.check)}</button>
      <button class="too-btn too-btn--remove too-btn--small" type="button" data-revoke="${escapeHtml(d.id)}">${icon('trash', true)}${escapeHtml(T.revoke)}</button></div>
    ${idToRevoke === d.id ? `<div class="app-dialog too-glass" role="alertdialog" aria-labelledby="revoke-${escapeHtml(d.id)}"><h3 id="revoke-${escapeHtml(d.id)}">${escapeHtml(t(T.revokeTitle, { name: d.name }))}</h3>
      <p>${escapeHtml(T.revokeDescription)}</p>
      <div class="app-buttons"><button class="too-btn app-remove-yes" type="button" data-revoke-yes="${escapeHtml(d.id)}" style="flex:1">${escapeHtml(T.revoke)}</button><button class="too-btn too-btn--secondary" type="button" data-revoke-no style="flex:1">${escapeHtml(TEXT.general.cancel)}</button></div></div>` : ''}
  </article>`;
}

function revokedCard(d: CredentialInfo): string {
  const r = KINDS.find((x) => x.kind === d.kind);
  return `<article class="app-access app-access--revoked"><div class="app-access__head"><span class="too-icon-background">${icon(r?.icon ?? 'padlock')}</span>
    <div style="flex:1;min-width:0"><div class="too-list__title app-truncate">${escapeHtml(d.name)}</div><div class="too-list__description">${escapeHtml(t(T.revokedDate, { data: shortDate(d.revokedAt) }))}</div></div>${badge('', T.revoked)}</div></article>`;
}

function formFields(kind: CredentialKind): string {
  const password = (label: string): string => `<div class="too-field"><label for="f-password">${escapeHtml(label)}</label><input id="f-password" type="password" autocomplete="new-password" spellcheck="false"></div>`;
  switch (kind) {
    case 'mail_app_password':
      return `<div class="too-field"><label for="f-mailbox">${escapeHtml(T.mailbox)}</label><select id="f-mailbox">${MAILBOXES.map((s) => `<option value="${s}">${s}</option>`).join('')}<option value="">${escapeHtml(T.otherMailbox)}</option></select></div>
        <div class="too-field" id="f-other-block" hidden><label for="f-name">${escapeHtml(T.mailboxName)}</label><input id="f-name" autocomplete="off"></div>
        ${password(T.appPassword)}
        <div class="too-field"><label for="f-user">${escapeHtml(T.account)}</label><input id="f-user" autocomplete="off"><span class="too-field__message">${escapeHtml(T.accountDescription)}</span></div>`;
    case 'computer_tunnel':
      return `<div class="too-field"><label for="f-name">${escapeHtml(T.computerName)}</label><input id="f-name" autocomplete="off"></div>
        <div class="app-form__row"><div class="too-field" style="flex:1"><label for="f-host">${escapeHtml(T.address)}</label><input id="f-host" autocomplete="off" spellcheck="false"></div>
          <div class="too-field" style="width:96px"><label for="f-port">${escapeHtml(T.port)}</label><input id="f-port" inputmode="numeric" value="22" autocomplete="off"></div></div>
        <div class="too-field"><label for="f-user">${escapeHtml(T.user)}</label><input id="f-user" autocomplete="off"></div>
        <div class="too-segment" role="group" aria-label="${escapeHtml(T.loginAria)}"><button type="button" data-authentication="key" aria-pressed="true">${escapeHtml(T.sshKey)}</button><button type="button" data-authentication="password" aria-pressed="false">${escapeHtml(T.password)}</button></div>
        <div class="too-field" id="f-key-block"><label for="f-key">${escapeHtml(T.privateKey)}</label><textarea id="f-key" rows="4" spellcheck="false" autocomplete="off" aria-describedby="f-key-description" style="height:auto;padding:10px 14px;font-family:var(--too-font-mono)"></textarea><span class="too-field__message" id="f-key-description">${escapeHtml(T.privateKeyDescription)}</span><input id="f-file" type="file" aria-label="${escapeHtml(T.keyFile)}"></div>
        <div id="f-password-block" hidden>${password(T.password)}</div>`;
    case 'server_sudo':
      return `<div class="too-field"><label for="f-name">${escapeHtml(T.server)}</label><select id="f-name">${SERVERS.map((s) => `<option value="${s}">${s}</option>`).join('')}</select></div>
        ${password(T.sudoPassword)}
        <div class="too-field"><label for="f-alias">${escapeHtml(T.aliasSsh)}</label><input id="f-alias" autocomplete="off" spellcheck="false"></div>`;
    default:
      return `<div class="too-field"><label for="f-name">${escapeHtml(T.sessionName)}</label><input id="f-name" autocomplete="off"></div>${password(T.unlockPassword)}`;
  }
}

/** Reguły pól formularza dostępu dla rodzaju (pola ukryte, na przykład hasło przy logowaniu kluczem, walidator pomija). */
export function rulesAccess(kind: CredentialKind): RuleMap {
  const name = [required, length(2, 80)];
  switch (kind) {
    case 'mail_app_password':
      return { 'f-name': name, 'f-password': [required, length(1, 256)], 'f-user': [accountName] };
    case 'computer_tunnel':
      return { 'f-name': name, 'f-host': [required, host], 'f-port': [port], 'f-user': [required, accountName],
        'f-key': [required, privateKey], 'f-password': [required, length(1, 256)] };
    case 'server_sudo':
      return { 'f-password': [required, length(1, 256)], 'f-alias': [aliasSsh] };
    default:
      return { 'f-name': name, 'f-password': [required, length(1, 256)] };
  }
}

export function mountAccesses(app: App, container: HTMLElement): () => void {
  container.innerHTML = `
    <div class="app-row app-row--spread"><h3 class="app-settings__title">${escapeHtml(T.title)}</h3><button class="too-btn too-btn--main too-btn--small" type="button" data-action="add" id="button-add" disabled>${icon('plus', true)}${escapeHtml(T.add)}</button></div>
    <p class="app-meta">${escapeHtml(T.description)}</p>
    ${NATIVE_CONFIRMATION ? '' : `<div class="too-message" role="note" data-accesses-without-confirmations>${icon('padlock')}<div><div class="too-message__description">${escapeHtml(T.requiresApp)}</div></div></div>`}
    <div id="form-place"></div><div id="after-write"></div>
    <div id="list-accesses" aria-live="polite" aria-busy="true">${skeletonState()}</div>`;
  const list = container.querySelector<HTMLElement>('#list-accesses')!;
  const formSlot = container.querySelector<HTMLElement>('#form-place')!;
  const afterSave = container.querySelector<HTMLElement>('#after-write')!;
  const addButton = container.querySelector<HTMLButtonElement>('#button-add')!;

  let active = true;
  let accesses: CredentialInfo[] = [];
  const states = new Map<string, CardState>();
  let idToRevoke: string | null = null;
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
      html += `<section class="app-group" aria-label="${escapeHtml(r.group)}"><div class="too-eyebrow">${escapeHtml(r.group)}</div><div class="app-grid-cards">${group.map((d) => accessCard(d, states.get(d.id), idToRevoke)).join('')}</div></section>`;
    }
    if (active.length === 0) html += `<div class="app-empty">${icon('padlock')}<h3>${escapeHtml(T.empty.title)}</h3><p>${escapeHtml(T.empty.description)}</p></div>`;
    if (revoked.length > 0) html += `<details class="app-revoked"><summary>${escapeHtml(t(T.revokedCount, { n: revoked.length }))}</summary><div class="app-grid-cards">${revoked.map(revokedCard).join('')}</div></details>`;
    list.innerHTML = html;
    list.setAttribute('aria-busy', 'false');
  }

  async function load(): Promise<void> {
    try {
      accesses = (await app.client.accesses()).items;
      if (!active) return;
      addButton.disabled = !NATIVE_CONFIRMATION; // Dodanie wymaga natywnego potwierdzenia (Windows Hello / biometria).
      renderList();
    } catch (error) {
      if (!active) return;
      addButton.disabled = true;
      if (error instanceof CoreError && error.code === 'E_FORBIDDEN') {
        list.innerHTML = `<div class="too-message" role="note" data-accesses-blocked>${icon('padlock')}<div><div class="too-message__title">${escapeHtml(T.unavailable.title)}</div><div class="too-message__description">${escapeHtml(T.unavailable.description)}</div></div></div>`;
      } else {
        list.innerHTML = errorMessageFrom(error, T.loadError, 'retry');
      }
      list.setAttribute('aria-busy', 'false');
    }
  }

  function renderForm(): void {
    if (!formKind) { formSlot.innerHTML = ''; return; }
    formSlot.innerHTML = `
      <form class="too-card app-form" id="form-access" novalidate autocomplete="off" aria-label="${escapeHtml(T.formAria)}">
        <div class="too-eyebrow">${escapeHtml(T.formTitle)}</div>
        <div class="too-segment app-segment-kind" role="group" aria-label="${escapeHtml(T.kindAria)}">${KINDS.map((r) => `<button type="button" data-kind="${r.kind}" aria-pressed="${r.kind === formKind}">${escapeHtml(r.name)}</button>`).join('')}</div>
        ${formFields(formKind)}
        <div id="error-form" role="alert"></div>
        <div id="confirmation-access"></div>
        <div class="app-buttons"><button class="too-btn too-btn--main" type="submit" id="save-access">${escapeHtml(TEXT.general.save)}</button><button class="too-btn too-btn--secondary" type="button" data-action="cancel-form">${escapeHtml(TEXT.general.cancel)}</button></div>
      </form>`;
    if (formKind === 'computer_tunnel') setAuthentication(authentication);
    validator?.detach();
    const form = formSlot.querySelector<HTMLElement>('#form-access')!;
    validator = attachValidation(form, () => (formKind ? rulesAccess(formKind) : {}),
      formSlot.querySelector<HTMLElement>('#error-form'));
  }

  function setAuthentication(mode: 'key' | 'password'): void {
    authentication = mode;
    for (const b of formSlot.querySelectorAll<HTMLElement>('[data-authentication]')) b.setAttribute('aria-pressed', String(b.dataset['authentication'] === mode));
    formSlot.querySelector<HTMLElement>('#f-key-block')!.hidden = mode !== 'key';
    formSlot.querySelector<HTMLElement>('#f-password-block')!.hidden = mode !== 'password';
  }

  const field = (id: string): string => formSlot.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`#${id}`)?.value ?? '';

  function readFields(kind: CredentialKind): FormFields {
    let name = field('f-name');
    if (kind === 'mail_app_password') name = field('f-mailbox') || field('f-name');
    return {
      name, password: field('f-password'), user: field('f-user'), host: field('f-host'), port: field('f-port'),
      authentication, privateKey: field('f-key'), alias: field('f-alias'),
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
    const el = formSlot.querySelector<HTMLElement>('#error-form');
    if (el) el.innerHTML = `<div class="too-message too-message--error">${icon('warning')}<div><div class="too-message__description" style="color:var(--too-text)">${escapeHtml(text)}</div>${description ? `<div class="too-message__description">${escapeHtml(description)}</div>` : ''}${detailsBlock(details)}</div></div>`;
  }

  async function save(): Promise<void> {
    if (!formKind || saving) return;
    const { body, missing } = buildBody(formKind, readFields(formKind));
    if (!body) { showFormError(t(missing.length === 1 ? T.fillField : T.fillFields, { fields: missing.join(', ') })); return; }
    const identity = app.client.identityForConfirmations();
    if (!identity) { showFormError(T.noPairing); return; }
    saving = true;
    const button = formSlot.querySelector<HTMLButtonElement>('#save-access');
    button?.classList.add('too-btn--loading');
    try {
      const confirmation = await accessConfirmation(identity, body as unknown as Record<string, unknown>);
      if (!confirmation) {
        button?.classList.remove('too-btn--loading');
        showFormError(T.requiresApp);
        return;
      }
      const next = await app.client.addAccess({ ...body, confirmation } as never);
      resetForm();
      app.toast(T.wasSaved);
      await load();
      afterSave.innerHTML = `<div class="too-message" role="status" data-after-save>${icon('ok')}<div style="flex:1"><div class="too-message__title">${escapeHtml(T.afterSaveTitle)}</div><div class="too-message__description">${escapeHtml(t(T.afterSaveDescription, { name: next.name }))}</div>
        <div class="app-buttons" style="margin-top:10px"><button class="too-btn too-btn--main too-btn--small" type="button" data-check="${escapeHtml(next.id)}" data-from-proposal>${escapeHtml(T.checkNow)}</button><button class="too-btn too-btn--quiet too-btn--small" type="button" data-action="later">${escapeHtml(TEXT.general.later)}</button></div></div></div>`;
    } catch (error) {
      button?.classList.remove('too-btn--loading');
      if (error instanceof CoreError && error.code === 'E_CONFLICT') showFormError(T.conflict.title, T.conflict.description, error.details);
      else { const o = errorDescription(error, T.saveError); showFormError(o.title, o.description, o.details); }
    } finally {
      saving = false;
    }
  }

  async function check(id: string): Promise<void> {
    states.set(id, { phase: 'checking' });
    renderList();
    try {
      const w = await app.client.checkAccess(id);
      const m = checkMessage(w);
      states.set(id, { phase: 'result', ok: m.ok, text: m.text });
    } catch (error) {
      states.set(id, { phase: 'result', ok: false, text: titleFromError(error, T.checkErrorDefault) });
    }
    if (active) renderList();
  }

  container.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    const kind = target.closest<HTMLElement>('[data-kind]');
    if (kind) { formKind = kind.dataset['kind'] as CredentialKind; renderForm(); return; }
    const auth = target.closest<HTMLElement>('[data-authentication]');
    if (auth) { setAuthentication(auth.dataset['authentication'] as 'key' | 'password'); return; }
    const checkEl = target.closest<HTMLElement>('[data-check]');
    if (checkEl) { afterSave.innerHTML = ''; void check(checkEl.dataset['check']!); return; }
    const revoke = target.closest<HTMLElement>('[data-revoke]');
    if (revoke) { idToRevoke = revoke.dataset['revoke']!; renderList(); return; }
    if (target.closest('[data-revoke-no]')) { idToRevoke = null; renderList(); return; }
    const revokeYes = target.closest<HTMLElement>('[data-revoke-yes]');
    if (revokeYes) {
      const id = revokeYes.dataset['revokeYes']!;
      idToRevoke = null;
      void app.client.revokeAccess(id).then(() => { states.delete(id); app.toast(T.revokedNotice); return load(); })
        .catch((e) => { app.toast(titleFromError(e, T.revocationError), 'error'); void load(); });
      return;
    }
    const action = target.closest<HTMLElement>('[data-action]')?.dataset['action'];
    if (action === 'add') { formKind = formKind ?? 'mail_app_password'; afterSave.innerHTML = ''; renderForm(); formSlot.querySelector<HTMLElement>('input, select')?.focus(); }
    if (action === 'cancel-form') resetForm();
    if (action === 'later') afterSave.innerHTML = '';
    if (action === 'retry') void load();
  });
  container.addEventListener('change', (z) => {
    const el = z.target as HTMLElement;
    if (el.id === 'f-mailbox') formSlot.querySelector<HTMLElement>('#f-other-block')!.hidden = (el as HTMLSelectElement).value !== '';
    if (el.id === 'f-file') {
      const file = (el as HTMLInputElement).files?.[0];
      if (file && file.size < 64_000) void file.text().then((t) => { const k = formSlot.querySelector<HTMLTextAreaElement>('#f-key'); if (k) k.value = t; (el as HTMLInputElement).value = ''; });
    }
  });
  container.addEventListener('submit', (z) => {
    z.preventDefault();
    const slot = formSlot.querySelector<HTMLElement>('#confirmation-access');
    if (!slot || !formKind) return;
    if (validator && !validator.validateAll()) return;
    const { body, missing } = buildBody(formKind, readFields(formKind));
    if (!body) { showFormError(t(missing.length === 1 ? T.fillField : T.fillFields, { fields: missing.join(', ') })); return; }
    formSlot.querySelector<HTMLElement>('#error-form')!.innerHTML = '';
    slot.innerHTML = `<div class="app-dialog too-glass" role="alertdialog" aria-labelledby="confirmation-title"><h3 id="confirmation-title">${escapeHtml(T.confirmTitle)}</h3>
      <p>${escapeHtml(T.confirmDescription)}</p>${detailsBlock(T.confirmDetails)}
      <div class="app-buttons"><button class="too-btn too-btn--main" type="button" data-confirm-write style="flex:1">${escapeHtml(T.confirmButton)}</button><button class="too-btn too-btn--secondary" type="button" data-cancel-write style="flex:1">${escapeHtml(TEXT.general.cancel)}</button></div></div>`;
    slot.querySelector<HTMLElement>('[data-confirm-write]')?.focus();
  });
  container.addEventListener('click', (z) => {
    const target = z.target as HTMLElement;
    if (target.closest('[data-confirm-write]')) void save();
    if (target.closest('[data-cancel-write]')) { const m = formSlot.querySelector<HTMLElement>('#confirmation-access'); if (m) m.innerHTML = ''; }
  });

  const unsubscribe = app.listen((k) => { if (k.type === 'access.changed') void load(); });
  void load();
  return () => { active = false; validator?.detach(); unsubscribe(); };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
