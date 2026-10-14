/** Pomocnicze kodowanie bajtów: Base64, szesnastkowe, UTF-8. */

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

export function randomToken(byteLength = 18): string {
  const raw = crypto.getRandomValues(new Uint8Array(byteLength));
  return toBase64(raw).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
