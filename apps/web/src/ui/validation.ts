// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/ui/validation.ts
// Responsibility:   Implements validation.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Walidacja pól i stanów formularzy klienta web. Komunikaty: TEKST.walidacja (eksport do contracts/schemas/text-pl.json).
// Stan błędu korzysta z istniejących klas zestawu (`too-field--error`, `too-field__message`) — bez nowych stylów.
// Zasady: błąd pokazywany po opuszczeniu pola albo po próbie wysłania (nie w trakcie pierwszego wpisywania);
// po poprawieniu błąd znika na bieżąco; pole błędne ma aria-invalid i komunikat w aria-describedby;
// przy wysyłce ognisko trafia na pierwsze błędne pole, a podsumowanie jest ogłaszane (role="alert").
import { numeral, t, TEXT } from '../text/pl.ts';
import { expansion, signalError } from './motion.ts';

const W = TEXT.validation;

export type Rule = (value: string) => string | null;
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

// Ta sekcja dotyczy tematu: reguły (czyste funkcje; zwracają komunikat albo null).
export const required: Rule = (w) => (w.length === 0 ? W.required : w.trim().length === 0 ? W.onlySpaces : null);
export const requiredChoice: Rule = (w) => (w ? null : W.requiredChoice);

export function length(min: number, max: number): Rule {
  return (w) => {
    const count = [...w.trim()].length;
    if (count === 0) return null;
    if (count < min) return t(W.tooShort, { count: numeral(min, W.chars) });
    if (count > max) return t(W.tooLong, { limitText: numeral(max, W.chars), count });
    return null;
  };
}

export function numberFromRange(min: number, max: number, message?: string): Rule {
  return (w) => {
    const s = w.trim();
    if (!s) return null;
    if (!/^\d+$/.test(s)) return message ?? W.count;
    const n = Number(s);
    return n >= min && n <= max ? null : (message ?? t(W.range, { min, max }));
  };
}

export const port: Rule = numberFromRange(1, 65535, W.port);

const HOST_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const IPV4_PATTERN = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6_PATTERN = /^[0-9a-f:]+$/i;
export const host: Rule = (w) => {
  const s = w.trim();
  if (!s) return null;
  if (IPV4_PATTERN.test(s) || (s.includes(':') && IPV6_PATTERN.test(s))) return null;
  return /^\d+(\.\d+)*$/.test(s) || !HOST_PATTERN.test(s) ? W.host : null;
};

export const accountName: Rule = (w) => (!w.trim() || /^[\p{L}\p{N}._@+-]+$/u.test(w.trim()) ? null : W.accountName);
export const aliasSsh: Rule = (w) => (!w.trim() || /^[A-Za-z0-9._-]+$/.test(w.trim()) ? null : W.aliasSsh);
export const privateKey: Rule = (w) =>
  !w.trim() || /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]+-----END [A-Z0-9 ]*PRIVATE KEY-----/.test(w.trim()) ? null : W.privateKey;
export function password(min: number): Rule {
  return (w) => (!w || w.length >= min ? null : t(W.password, { count: numeral(min, W.chars) }));
}

/** Funkcja czyści kod parowania: zostaje 10 znaków A–Z i 0–9 po usunięciu spacji i myślników (wielkość liter bez znaczenia). */
export function cleanPairingCode(w: string): string {
  return w.replace(/[\s-]/g, '').toUpperCase();
}
export const pairingCode: Rule = (w) => {
  const k = cleanPairingCode(w);
  if (!k) return null;
  if (!/^[A-Z0-9]+$/.test(k)) return W.pairingCodeChars;
  return k.length === 10 ? null : W.pairingCode;
};

/** Pierwszy komunikat spośród reguł (kolejność ma znaczenie: najpierw „wymagane”). */
export function check(value: string, rules: readonly Rule[]): string | null {
  for (const r of rules) {
    const k = r(value);
    if (k) return k;
  }
  return null;
}

// Ta sekcja dotyczy tematu: stan pola w DOM.
/** Klasy pola: domyślnie zestaw klienta web; rozszerzenie przeglądarki ma własne (`field`, `field__description`, `field--error`). */
export interface FieldClasses { field: string; message: string; error: string }
export const WEB_CLASSES: FieldClasses = { field: 'too-field', message: 'too-field__message', error: 'too-field--error' };
let classes: FieldClasses = WEB_CLASSES;
/** Ustawia klasy pól dla całego klienta (wywołanie raz przy starcie, na przykład w rozszerzeniu). */
export function setFieldClasses(k: FieldClasses): void { classes = k; }

interface FieldState { originalDescription: string | null; touched: boolean }
const states = new WeakMap<Field, FieldState>();

/** Stan pola tworzony przy pierwszym kontakcie: zapamiętuje opis pierwotny (podpowiedź pod polem), zanim zastąpi go błąd. */
function fieldState(field: Field): FieldState {
  let state = states.get(field);
  if (!state) {
    const el = field.closest(`.${classes.field}`)?.querySelector<HTMLElement>(`:scope > .${classes.message}`);
    state = { originalDescription: el && !el.hidden && el.textContent ? el.textContent : null, touched: false };
    states.set(field, state);
  }
  return state;
}

function fieldMessage(field: Field): HTMLElement | null {
  const block = field.closest(`.${classes.field}`);
  if (!block) return null;
  let el = block.querySelector<HTMLElement>(`:scope > .${classes.message}`);
  if (!el) {
    el = document.createElement('span');
    el.className = classes.message;
    el.id = `${field.id || 'field'}-walidacja`;
    el.hidden = true;
    block.append(el);
  }
  if (!el.id) el.id = `${field.id || 'field'}-opis`;
  const descriptions = new Set((field.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
  descriptions.add(el.id);
  field.setAttribute('aria-describedby', [...descriptions].join(' '));
  return el;
}

/** Ustawia albo zdejmuje stan błędu pola (`null` = poprawne). Przywraca opis pierwotny pola po poprawieniu. */
export function setError(field: Field, message: string | null, options: { signal?: boolean } = {}): void {
  const block = field.closest(`.${classes.field}`);
  const state = fieldState(field);
  const el = fieldMessage(field);
  const was = block?.classList.contains(classes.error) ?? false;
  block?.classList.toggle(classes.error, message !== null);
  if (message) field.setAttribute('aria-invalid', 'true');
  else field.removeAttribute('aria-invalid');
  if (!el) return;
  if (message) {
    el.hidden = false;
    if (el.textContent !== message) {
      el.textContent = message;
      if (!was) expansion(el);
    }
    if (options.signal) signalError(field);
  } else if (state.originalDescription !== null) {
    el.textContent = state.originalDescription;
    el.hidden = false;
  } else {
    el.textContent = '';
    el.hidden = true;
  }
}

export type RuleMap = Record<string, readonly Rule[]>;

export interface Validator {
  /** Sprawdza wszystkie pola; przy błędach ustawia stany, ognisko na pierwszym i podsumowanie. Zwraca `true`, gdy poprawne. */
  validateAll(): boolean;
  /** Sprawdza jedno pole (na przykład po zmianie zależnej). */
  checkField(id: string): boolean;
  /** Czyści stany błędów (na przykład po anulowaniu formularza). */
  clear(): void;
  detach(): void;
}

/**
 * Funkcja podłącza walidację do formularza: `map` przypisuje reguły do identyfikatora pola. Pola nieobecne albo ukryte (`hidden` u przodka)
 * są pomijane. `summary` jest elementem z role="alert" na komunikat zbiorczy (opcjonalnie).
 */
export function attachValidation(form: HTMLElement, map: RuleMap | (() => RuleMap), summary?: HTMLElement | null): Validator {
  const rules = (): RuleMap => (typeof map === 'function' ? map() : map);
  const field = (id: string): Field | null => form.querySelector<Field>(`#${CSS.escape(id)}`);
  const visible = (p: Field): boolean => !p.closest('[hidden]') && !p.disabled;

  function checkField(id: string, signal = false): boolean {
    const p = field(id);
    const r = rules()[id];
    if (!p || !r || !visible(p)) return true;
    const k = check(p.value, r);
    setError(p, k, { signal });
    return k === null;
  }

  const onBlur = (z: Event): void => {
    const p = z.target as Field;
    if (!p.id || !(p.id in rules())) return;
    fieldState(p).touched = true;
    if (p.value !== '') checkField(p.id);
  };
  const onInput = (z: Event): void => {
    const p = z.target as Field;
    if (!p.id || !(p.id in rules())) return;
    // Po pierwszym błędzie pole sprawdza się na bieżąco, żeby komunikat zniknął zaraz po poprawieniu.
    if (p.getAttribute('aria-invalid') === 'true' || states.get(p)?.touched) checkField(p.id);
  };
  form.addEventListener('focusout', onBlur);
  form.addEventListener('input', onInput);
  form.addEventListener('change', onInput);

  return {
    validateAll(): boolean {
      const invalid = Object.keys(rules()).filter((id) => !checkField(id, true));
      if (summary) {
        summary.innerHTML = '';
        if (invalid.length) {
          const o = invalid.length === 1 ? W.summarySingle : W.summary;
          const div = document.createElement('div');
          div.className = 'too-message too-message--error';
          const title = document.createElement('div');
          title.className = 'too-message__title';
          title.textContent = o.title;
          const description = document.createElement('div');
          description.className = 'too-message__description';
          description.textContent = o.description;
          const content = document.createElement('div');
          content.append(title, description);
          div.append(content);
          summary.append(div);
          expansion(div);
        }
      }
      if (invalid.length) field(invalid[0]!)?.focus();
      return invalid.length === 0;
    },
    checkField: (id: string) => checkField(id),
    clear(): void {
      for (const id of Object.keys(rules())) {
        const p = field(id);
        if (p) { setError(p, null); states.delete(p); }
      }
      if (summary) summary.innerHTML = '';
    },
    detach(): void {
      form.removeEventListener('focusout', onBlur);
      form.removeEventListener('input', onInput);
      form.removeEventListener('change', onInput);
    },
  };
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
