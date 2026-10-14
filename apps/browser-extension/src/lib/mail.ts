/**
 * Poczta w przeglądarce (ADR-3): rozszerzenie podaje rdzeniowi tylko identyfikator wiadomości z adresu strony;
 * treść pobiera rdzeń przez JMAP. Klienty: Danaco Mail (mail.danaco-group.pl) i Nexus Mail web.
 */

declare const __E2E__: boolean;

export const MAIL_HOSTS: readonly RegExp[] = [
  /^mail\.danaco-group\.pl$/i,
  /^nexus-mail\.danaco-group\.pl$/i,
  // kompilacja testowa E2E: strona próbna poczty na 127.0.0.1
  ...(typeof __E2E__ !== 'undefined' && __E2E__ ? [/^127\.0\.0\.1$/] : []),
];

const ID = /^[A-Za-z0-9_.:@=\-]{1,200}$/;

export function isMailUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === 'https:' || u.protocol === 'http:') && MAIL_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

/** Identyfikator wiadomości z adresu: parametry zapytania, segment ścieżki /message|msg|mail/<id>, fragment #/…/<id>. */
export function extractMessageId(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  for (const name of ['_uid', 'uid', 'message', 'messageId', 'msg', 'id', 'email']) {
    const v = u.searchParams.get(name);
    if (v && ID.test(v)) return v;
  }
  const keywords = new Set(['message', 'messages', 'msg', 'mail', 'email', 'thread']);
  for (const part of [u.pathname, u.hash.replace(/^#/, '')]) {
    const segments = part.split('/').filter(Boolean);
    // identyfikator = segment po OSTATNIM słowie kluczowym (np. /mail/message/<id>)
    for (let i = segments.length - 2; i >= 0; i--) {
      if (!keywords.has((segments[i] ?? '').toLowerCase())) continue;
      let v = '';
      try { v = decodeURIComponent(segments[i + 1] ?? ''); } catch { v = ''; }
      if (v && ID.test(v) && !keywords.has(v.toLowerCase())) return v;
    }
  }
  return null;
}

/** Funkcja wstrzykiwana do karty POD KLIKNIĘCIEM użytkownika: wstawia tekst do pola odpowiedzi (nie wysyła). */
export function insertReplyInPage(text: string): { ok: boolean; reason?: string } {
  const isEditable = (el: Element | null): el is HTMLElement =>
    !!el && (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === 'text') ||
      (el instanceof HTMLElement && (el.isContentEditable || el.getAttribute('role') === 'textbox')));
  const visible = (el: Element) => (el as HTMLElement).offsetParent !== null;
  let target: HTMLElement | null = isEditable(document.activeElement) ? (document.activeElement as HTMLElement) : null;
  if (!target) {
    const candidates = Array.from(document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]'));
    target = (candidates.find((c) => isEditable(c) && visible(c)) as HTMLElement | undefined) ?? null;
  }
  if (!target) return { ok: false, reason: 'Nie znaleziono pola odpowiedzi na stronie.' };
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
    target.value = text;
  } else {
    target.textContent = text;
  }
  target.dispatchEvent(new Event('input', { bubbles: true }));
  target.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: true };
}
